/**
 * 管理面路由：配置的分组列表、单条读取、新增、编辑、删除与启停。
 * 复用约定：租户由 createTenantGuard 从 body 解析；入参经 zod schema 校验，文档组装与校验复用 lib 模块。
 * 关键约束：新增键按格式校验，可声明分组/值类型/加密标记，公开范围固定为内部；所有写操作经 version CAS 并回填审计键名。
 */
import { PermissionCode } from '@packages/contracts'
import { createSchema, keySchema, parseBody, toggleSchema, updateSchema } from './fields'
import { adminGuards, handleRoute, type OptionRoute } from './shared'
import type { OptionDoc, OptionValueType } from '../lib/types'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { OPTION_ACTIONS } from '../lib/constants'
import { OPTION_MESSAGES } from '../lib/messages'
import {
    createOption,
    listGrouped,
    readAdminOptionValue,
    removeOption,
    toggleOptionStatus,
    updateOption,
} from '../lib/options.service'
import { OptionsRequestError, okResult, type OptionPayload } from '../lib/response'
import { getStore } from '../lib/store'
import { validateOptionKey, validateOptionValue } from '../lib/validation'
import { requireTenant, createTenantGuard, type OptionsScope } from '../middleware'

const guards = (permission: string): readonly HttpGuard<OptionsScope>[] => [
    ...adminGuards(permission),
    createTenantGuard(),
]

function assertOptionKey(key: string): void {
    const keyError = validateOptionKey(key)
    if (keyError !== null) throw new OptionsRequestError(400, 'PARAMS_INVALID', keyError)
}

export const adminRoutes: readonly OptionRoute[] = [
    {
        method: 'POST',
        path: '/admin/list',
        guards: guards(PermissionCode.OPTIONS_READ),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.listGrouped, async () => {
                const tenantId = requireTenant(ctx.scope)
                return okResult(
                    ctx.scope,
                    { groups: await listGrouped(getStore(), tenantId) },
                    OPTION_ACTIONS.listGrouped,
                )
            }),
    },
    {
        method: 'POST',
        path: '/admin/get',
        guards: guards(PermissionCode.OPTIONS_READ),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.get, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { key } = parseBody(keySchema, ctx.request)
                assertOptionKey(key)
                // 加密配置项管理端只返回固定掩码，明文仅在 internal 端点服务端内部使用
                const value = await readAdminOptionValue(getStore(), tenantId, key)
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
                const {
                    key,
                    value,
                    desc,
                    group = 'general',
                    valueType,
                    defaultValue,
                    candidates,
                    encrypt: isEncryptedInput = false,
                } = parseBody(createSchema, ctx.request)
                ctx.scope.auditKey = key
                assertOptionKey(key)
                const isEncrypted = isEncryptedInput || valueType === 'secret'
                const effectiveType: OptionValueType = isEncrypted ? 'secret' : (valueType ?? 'string')
                const valueError = validateOptionValue(value, effectiveType, candidates)
                if (valueError !== null) {
                    const code = valueError.includes('大小') ? 'VALUE_TOO_LARGE' : 'VALUE_EMPTY'
                    throw new Error(code)
                }
                const now = Date.now()
                const doc: OptionDoc = {
                    key,
                    value,
                    type: effectiveType,
                    group,
                    desc: desc ?? null,
                    ...(defaultValue === undefined ? {} : { defaultValue }),
                    ...(candidates === undefined ? {} : { candidates }),
                    status: 1,
                    isEncrypted,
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
                const { key, value = '', version } = parseBody(updateSchema, ctx.request)
                ctx.scope.auditKey = key
                assertOptionKey(key)
                const dto = await updateOption(getStore(), tenantId, key, value, version, {})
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
                const { key } = parseBody(keySchema, ctx.request)
                ctx.scope.auditKey = key
                assertOptionKey(key)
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
                const { key, version } = parseBody(toggleSchema, ctx.request)
                ctx.scope.auditKey = key
                assertOptionKey(key)
                const dto = await toggleOptionStatus(getStore(), tenantId, key, version)
                return okResult(ctx.scope, { option: dto }, OPTION_ACTIONS.toggleStatus)
            }),
    },
]
