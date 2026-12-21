/**
 * 管理面路由：配置的分组列表、单条读取、新增、编辑、删除与启停。
 * 复用约定：租户由 createTenantGuard 从 body 解析；文档组装与校验复用 lib 模块，响应由 okResult 构造。
 * 关键约束：新增键必须命中预设，编辑 secret 留空保持原密文；所有写操作经 version CAS。
 */
import { PermissionCode } from '@packages/contracts'
import { readBody, readNumberField, readStringField, requireStringField } from './fields'
import { adminGuards, handleRoute, type OptionRoute } from './shared'
import type { OptionDoc } from '../lib/types'
import type { DispatchResult } from 'cloudbaseone/runtime/middleware'
import { OPTION_ACTIONS } from '../lib/constants'
import { OPTION_MESSAGES } from '../lib/messages'
import {
    createOption,
    listGrouped,
    removeOption,
    resolveValue,
    toggleOptionStatus,
    updateOption,
} from '../lib/options.service'
import { PRESET_BY_KEY } from '../lib/presets'
import { OptionsRequestError, okResult, type OptionPayload } from '../lib/response'
import { getStore } from '../lib/store'
import { validateOptionKey, validateOptionValue } from '../lib/validation'
import { requireTenant, createTenantGuard } from '../middleware'

const guards = (permission: string): readonly ReturnType<typeof createTenantGuard>[] => [
    ...adminGuards(permission),
    createTenantGuard('body'),
]

function assertPresetKey(key: string): void {
    const keyError = validateOptionKey(key)
    if (keyError !== null) {
        throw new OptionsRequestError(400, 'PARAMS_INVALID', keyError === '配置键名不在预设列表中'
            ? OPTION_MESSAGES.keyNotPreset
            : keyError)
    }
}

export const adminRoutes: readonly OptionRoute[] = [
    {
        method: 'POST',
        path: '/admin/list',
        guards: guards(PermissionCode.OPTIONS_READ),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.listGrouped, async () => {
                const tenantId = requireTenant(ctx.scope)
                return okResult(ctx.scope, { groups: await listGrouped(getStore(), tenantId) }, OPTION_ACTIONS.listGrouped)
            }),
    },
    {
        method: 'POST',
        path: '/admin/get',
        guards: guards(PermissionCode.OPTIONS_READ),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.get, async () => {
                const tenantId = requireTenant(ctx.scope)
                const body = readBody(ctx.request)
                const key = requireStringField(body, 'key')
                assertPresetKey(key)
                const value = await resolveValue(getStore(), tenantId, key)
                if (value === null) throw new OptionsRequestError(404, 'NOT_FOUND', OPTION_MESSAGES.notFound)
                return okResult(ctx.scope, { key, value }, OPTION_ACTIONS.get)
            }),
    },
    {
        method: 'POST',
        path: '/admin/create',
        guards: guards(PermissionCode.OPTIONS_UPDATE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.create, async () => {
                const tenantId = requireTenant(ctx.scope)
                const body = readBody(ctx.request)
                const key = requireStringField(body, 'key')
                const value = requireStringField(body, 'value')
                assertPresetKey(key)
                const preset = PRESET_BY_KEY.get(key)
                if (preset === undefined) throw new OptionsRequestError(400, 'PARAMS_INVALID', OPTION_MESSAGES.keyNotPreset)
                const valueError = validateOptionValue(value, preset)
                if (valueError !== null) {
                    const code = valueError.includes('大小') ? 'VALUE_TOO_LARGE'
                        : valueError.includes('可选参数') ? 'VALUE_NOT_CANDIDATE' : 'VALUE_EMPTY'
                    throw new Error(code)
                }
                const now = Date.now()
                const doc: OptionDoc = {
                    key,
                    value,
                    type: preset.valueType,
                    group: preset.group,
                    desc: typeof body['desc'] === 'string' ? body['desc'] : preset.desc,
                    status: 1,
                    isEncrypted: preset.encrypt,
                    isSystem: false,
                    version: 1,
                    tenantId,
                    createdAt: now,
                    updatedAt: now,
                }
                const dto = await createOption(getStore(), tenantId, doc, value)
                return okResult(ctx.scope, { option: dto }, OPTION_ACTIONS.create)
            }),
    },
    {
        method: 'POST',
        path: '/admin/update',
        guards: guards(PermissionCode.OPTIONS_UPDATE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.update, async () => {
                const tenantId = requireTenant(ctx.scope)
                const body = readBody(ctx.request)
                const key = requireStringField(body, 'key')
                const value = readStringField(body, 'value') ?? ''
                const version = readNumberField(body, 'version')
                assertPresetKey(key)
                if (version === undefined) throw new OptionsRequestError(400, 'PARAMS_INVALID', '缺少 version')
                const preset = PRESET_BY_KEY.get(key)
                if (preset !== undefined && value.length > 0) {
                    const valueError = validateOptionValue(value, preset)
                    if (valueError !== null) {
                        const code = valueError.includes('大小') ? 'VALUE_TOO_LARGE'
                            : valueError.includes('可选参数') ? 'VALUE_NOT_CANDIDATE' : 'VALUE_EMPTY'
                        throw new Error(code)
                    }
                }
                const dto = await updateOption(getStore(), tenantId, key, value, version, {
                    ...(preset !== undefined ? { group: preset.group } : {}),
                })
                return okResult(ctx.scope, { option: dto }, OPTION_ACTIONS.update)
            }),
    },
    {
        method: 'POST',
        path: '/admin/delete',
        guards: guards(PermissionCode.OPTIONS_UPDATE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.remove, async () => {
                const tenantId = requireTenant(ctx.scope)
                const body = readBody(ctx.request)
                const key = requireStringField(body, 'key')
                assertPresetKey(key)
                await removeOption(getStore(), tenantId, key)
                return okResult(ctx.scope, { key }, OPTION_ACTIONS.remove)
            }),
    },
    {
        method: 'POST',
        path: '/admin/toggle',
        guards: guards(PermissionCode.OPTIONS_UPDATE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.toggleStatus, async () => {
                const tenantId = requireTenant(ctx.scope)
                const body = readBody(ctx.request)
                const key = requireStringField(body, 'key')
                const version = readNumberField(body, 'version')
                assertPresetKey(key)
                if (version === undefined) throw new OptionsRequestError(400, 'PARAMS_INVALID', '缺少 version')
                const dto = await toggleOptionStatus(getStore(), tenantId, key, version)
                return okResult(ctx.scope, { option: dto }, OPTION_ACTIONS.toggleStatus)
            }),
    },
]
