/**
 * 商品域扩展路由：SKU 规格模板与售后模板。
 * 复用约定：入参经 zod 校验，数据经 RPC 端口，读用 product:read、写用 product:update。
 * 关键约束：订单与场景/代理商能力已分别迁至 order、scene、agent 模块，本函数不承载。
 */
import {
    aftersaleTemplateListSchema,
    aftersaleTemplateUpsertSchema,
    idOnlySchema,
    parseBody,
    skuTemplateUpsertSchema,
} from './fields'
import { handleRoute, PRODUCT_PATHS, readGuards, writeGuards, type ProductRoute } from './shared'
import type { ProductRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ProductEndpoint } from '../../../modules/product/product.contracts'
import { okResult, type ProductPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createExtensionRoutes(rpc: ProductRpc, store: SessionAuthStore): readonly ProductRoute[] {
    return [
        {
            method: 'POST',
            path: PRODUCT_PATHS.skuTemplatesList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.SKU_TEMPLATES_LIST, async () => {
                    const items = await rpc.skuTemplateList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, { items }, ProductEndpoint.SKU_TEMPLATES_LIST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.skuTemplatesUpsert,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.SKU_TEMPLATES_UPSERT, async () => {
                    const input = parseBody(skuTemplateUpsertSchema, ctx.request)
                    const data = await rpc.skuTemplateUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, ProductEndpoint.SKU_TEMPLATES_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.skuTemplatesDelete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.SKU_TEMPLATES_DELETE, async () => {
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.skuTemplateDelete(requireTenant(ctx.scope), id)
                    return okResult(ctx.scope, data, ProductEndpoint.SKU_TEMPLATES_DELETE)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.aftersaleTemplatesList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.AFTERSALE_TEMPLATES_LIST, async () => {
                    const input = parseBody(aftersaleTemplateListSchema, ctx.request)
                    const items = await rpc.aftersaleTemplateList(requireTenant(ctx.scope), input.keyword ?? '')
                    return okResult(ctx.scope, { items }, ProductEndpoint.AFTERSALE_TEMPLATES_LIST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.aftersaleTemplatesUpsert,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.AFTERSALE_TEMPLATES_UPSERT, async () => {
                    const input = parseBody(aftersaleTemplateUpsertSchema, ctx.request)
                    const data = await rpc.aftersaleTemplateUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, ProductEndpoint.AFTERSALE_TEMPLATES_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.aftersaleTemplatesDelete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.AFTERSALE_TEMPLATES_DELETE, async () => {
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.aftersaleTemplateDelete(requireTenant(ctx.scope), id)
                    return okResult(ctx.scope, data, ProductEndpoint.AFTERSALE_TEMPLATES_DELETE)
                }),
        },
    ]
}
