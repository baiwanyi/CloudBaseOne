/**
 * 公开面路由：登录前的配置批量读取、公开配置目录与 Schema 描述，仅放行数据库公开白名单键。
 * 复用约定：租户由守卫回填；入参经 zod schema 校验，白名单经 public_option_list 动态读取，目录与 Schema 按配置文档构造。
 * 关键约束：无鉴权仅限流；非白名单与 secret 键静默忽略，只回非加密元数据，阻断枚举与泄露。
 */
import { batchSchema, parseBody, publicCatalogSchema, publicSchemaBodySchema } from './fields'
import { handleRoute, publicGuards, type OptionRoute } from './shared'
import type { OptionDoc, PublicOptionCatalogItem, PublicOptionSchemaItem } from '../lib/types'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { OPTION_ACTIONS } from '../lib/constants'
import { batchPublicValues } from '../lib/options.service'
import { okResult, type OptionPayload } from '../lib/response'
import { batchGetDocs, getStore, listPublicOptionKeys } from '../lib/store'
import { createTenantGuard, requireTenant } from '../middleware'

/** 把已放行配置文档裁剪为公开目录项 */
function toCatalogItem(doc: OptionDoc): PublicOptionCatalogItem {
    return {
        key: doc.key,
        group: doc.group,
        desc: doc.desc ?? '',
        valueType: doc.type,
        ...(doc.defaultValue === undefined ? {} : { defaultValue: doc.defaultValue }),
        ...(doc.candidates === undefined ? {} : { candidates: doc.candidates }),
    }
}

/** 把已放行配置文档裁剪为 JSON Schema 描述 */
function toSchemaItem(doc: OptionDoc): PublicOptionSchemaItem {
    return {
        key: doc.key,
        type: doc.type === 'number' ? 'number' : 'string',
        description: doc.desc ?? '',
        ...(doc.candidates === undefined ? {} : { enum: doc.candidates }),
        ...(doc.defaultValue === undefined ? {} : { default: doc.defaultValue }),
    }
}

export const publicRoutes: readonly OptionRoute[] = [
    {
        method: 'POST',
        path: '/public/batch',
        guards: [...publicGuards(), createTenantGuard()],
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.batch, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { keys } = parseBody(batchSchema, ctx.request)
                const allowed = new Set(await listPublicOptionKeys(tenantId))
                const values = await batchPublicValues(getStore(), tenantId, keys.filter((key) => allowed.has(key)))
                return okResult(ctx.scope, { values }, OPTION_ACTIONS.batch)
            }),
    },
    {
        method: 'POST',
        path: '/public/catalog',
        guards: [...publicGuards(), createTenantGuard()],
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.publicCatalog, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { group } = parseBody(publicCatalogSchema, ctx.request)
                const keys = await listPublicOptionKeys(tenantId)
                const docs = await batchGetDocs(getStore(), tenantId, keys)
                const items = docs
                    .filter((doc) => (group === undefined || doc.group === group) && doc.type !== 'secret')
                    .map(toCatalogItem)
                return okResult(ctx.scope, { items }, OPTION_ACTIONS.publicCatalog)
            }),
    },
    {
        method: 'POST',
        path: '/public/schema',
        guards: [...publicGuards(), createTenantGuard()],
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.publicSchema, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { keys: requested } = parseBody(publicSchemaBodySchema, ctx.request)
                const allowed = await listPublicOptionKeys(tenantId)
                const keys = requested === undefined ? allowed : allowed.filter((key) => requested.includes(key))
                const docs = await batchGetDocs(getStore(), tenantId, keys)
                return okResult(
                    ctx.scope,
                    { items: docs.filter((doc) => doc.type !== 'secret').map(toSchemaItem) },
                    OPTION_ACTIONS.publicSchema,
                )
            }),
    },
]
