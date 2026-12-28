/**
 * 管理面路由：配置的分组列表、单条读取、新增、编辑、删除与启停。
 * 复用约定：租户由 createTenantGuard 从 body 解析；入参经 zod schema 校验，文档组装与校验复用 lib 模块。
 * 关键约束：新增键按格式校验，可声明分组/值类型/加密标记；公开范围由数据库白名单控制，secret 项禁止公开；写操作经 version CAS 并回填审计键名。
 */
import { PermissionCode } from '@packages/contracts'
import {
    createSchema,
    publicKeysSchema,
    historySchema,
    importSchema,
    keySchema,
    parseBody,
    rollbackSchema,
    testConnectionSchema,
    toggleSchema,
    updateSchema,
} from './fields'
import { adminGuards, handleRoute, type OptionRoute } from './shared'
import type { OptionDoc, OptionValueType } from '../lib/types'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { getConfig } from '../lib/config'
import { OPTION_ACTIONS } from '../lib/constants'
import { OPTION_MESSAGES } from '../lib/messages'
import {
    createOption,
    exportOptions,
    importOptions,
    listGrouped,
    listHistory,
    readAdminOptionValue,
    removeOption,
    rollbackOption,
    toggleOptionStatus,
    updateOption,
} from '../lib/options.service'
import { OptionsRequestError, okResult, type OptionPayload } from '../lib/response'
import { getStore, grantPublicOption, listPublicOptionKeys, revokePublicOption } from '../lib/store'
import { testConnectionTarget } from '../lib/test-connection'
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

/** 历史流水操作者：会话模式取 uid，管理密钥模式取摘要前缀 */
function resolveOperator(scope: OptionsScope): string | null {
    if (scope.sessionUid !== null) return scope.sessionUid
    return scope.keyId === null ? null : `admin:${scope.keyId}`
}

export const adminRoutes: readonly OptionRoute[] = [
    {
        method: 'POST',
        path: '/admin/list',
        guards: guards(PermissionCode.CONFIG_MANAGE),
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
        guards: guards(PermissionCode.CONFIG_MANAGE),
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
        guards: guards(PermissionCode.CONFIG_MANAGE),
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
                    isPublic = false,
                } = parseBody(createSchema, ctx.request)
                assertOptionKey(key)
                const isEncrypted = isEncryptedInput || valueType === 'secret'
                if (isPublic && isEncrypted) {
                    throw new OptionsRequestError(400, 'PARAMS_INVALID', '加密配置项不可公开')
                }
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
                const dto = await createOption(getStore(), tenantId, doc, value, resolveOperator(ctx.scope))
                if (isPublic && !isEncrypted) await grantPublicOption(tenantId, key)
                return okResult(ctx.scope, { option: dto }, OPTION_ACTIONS.create)
            }),
    },
    {
        method: 'POST',
        path: '/admin/update',
        guards: guards(PermissionCode.CONFIG_MANAGE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.update, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { key, value = '', version } = parseBody(updateSchema, ctx.request)
                assertOptionKey(key)
                const dto = await updateOption(getStore(), tenantId, key, value, version, {}, resolveOperator(ctx.scope))
                return okResult(ctx.scope, { option: dto }, OPTION_ACTIONS.update)
            }),
    },
    {
        method: 'POST',
        path: '/admin/delete',
        guards: guards(PermissionCode.CONFIG_MANAGE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.remove, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { key } = parseBody(keySchema, ctx.request)
                assertOptionKey(key)
                await removeOption(getStore(), tenantId, key, resolveOperator(ctx.scope))
                return okResult(ctx.scope, { key }, OPTION_ACTIONS.remove)
            }),
    },
    {
        method: 'POST',
        path: '/admin/toggle',
        guards: guards(PermissionCode.CONFIG_MANAGE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.toggleStatus, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { key, version } = parseBody(toggleSchema, ctx.request)
                assertOptionKey(key)
                const dto = await toggleOptionStatus(getStore(), tenantId, key, version, resolveOperator(ctx.scope))
                return okResult(ctx.scope, { option: dto }, OPTION_ACTIONS.toggleStatus)
            }),
    },
    {
        method: 'POST',
        path: '/admin/history',
        guards: guards(PermissionCode.CONFIG_MANAGE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.history, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { key, limit, offset } = parseBody(historySchema, ctx.request)
                const data = await listHistory(getStore(), tenantId, key ?? '', limit, offset)
                return okResult(ctx.scope, data, OPTION_ACTIONS.history)
            }),
    },
    {
        method: 'POST',
        path: '/admin/rollback',
        guards: guards(PermissionCode.CONFIG_MANAGE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.rollback, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { historyId } = parseBody(rollbackSchema, ctx.request)
                const data = await rollbackOption(getStore(), tenantId, historyId, resolveOperator(ctx.scope))
                return okResult(ctx.scope, data, OPTION_ACTIONS.rollback)
            }),
    },
    {
        method: 'POST',
        path: '/admin/export',
        guards: guards(PermissionCode.CONFIG_MANAGE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.exportOptions, async () => {
                const tenantId = requireTenant(ctx.scope)
                const data = await exportOptions(getStore(), tenantId)
                return okResult(ctx.scope, data, OPTION_ACTIONS.exportOptions)
            }),
    },
    {
        method: 'POST',
        path: '/admin/import',
        guards: guards(PermissionCode.CONFIG_MANAGE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.importOptions, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { items } = parseBody(importSchema, ctx.request)
                const data = await importOptions(getStore(), tenantId, items, resolveOperator(ctx.scope))
                return okResult(ctx.scope, data, OPTION_ACTIONS.importOptions)
            }),
    },
    {
        method: 'POST',
        path: '/admin/test-connection',
        guards: guards(PermissionCode.CONFIG_MANAGE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.testConnection, async () => {
                const { url } = parseBody(testConnectionSchema, ctx.request)
                const data = await testConnectionTarget(url, getConfig().testConnectionHosts)
                return okResult(ctx.scope, data, OPTION_ACTIONS.testConnection)
            }),
    },
    {
        method: 'POST',
        path: '/admin/public-keys',
        guards: guards(PermissionCode.CONFIG_MANAGE),
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.publicKeys, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { action, key } = parseBody(publicKeysSchema, ctx.request)
                if (action === 'list') {
                    return okResult(ctx.scope, { keys: await listPublicOptionKeys(tenantId) }, OPTION_ACTIONS.publicKeys)
                }
                if (key === undefined) throw new OptionsRequestError(400, 'PARAMS_INVALID', '缺少配置键')
                assertOptionKey(key)
                const isSucceeded = action === 'grant'
                    ? await grantPublicOption(tenantId, key)
                    : await revokePublicOption(tenantId, key)
                if (!isSucceeded) throw new OptionsRequestError(404, 'NOT_FOUND', OPTION_MESSAGES.notFound)
                return okResult(ctx.scope, { key, action }, OPTION_ACTIONS.publicKeys)
            }),
    },
]
