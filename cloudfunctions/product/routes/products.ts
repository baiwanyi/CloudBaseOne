/**
 * 商品域管理路由（二）：商品列表、详情、保存、删除、上下架、克隆与价格日志。
 * 复用约定：SPU 主表经 product_upsert，SKU 与属性值按需分别调用替换端点，字段由 zod 白名单校验。
 * 关键约束：保存成功返回商品 ID，SKU/属性存在时才执行替换；不存在资源统一 404。
 */
import {
    idOnlySchema,
    parseBody,
    productAttributeSetSchema,
    productListSchema,
    productPriceLogsSchema,
    publicIdSchema,
    productStatusSchema,
    productUpsertSchema,
} from './fields'
import { compactPayload, handleRoute, PRODUCT_PATHS, readGuards, writeGuards, type ProductRoute } from './shared'
import type { ProductRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ProductEndpoint } from '../../../modules/product/product.contracts'
import { okResult, ProductRequestError, type ProductPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createProductRoutes(rpc: ProductRpc, store: SessionAuthStore): readonly ProductRoute[] {
    return [
        {
            method: 'POST',
            path: PRODUCT_PATHS.productsList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.PRODUCTS_LIST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(productListSchema, ctx.request)
                    const result = await rpc.productList(tenantId, compactPayload(input))
                    return okResult(ctx.scope, result, ProductEndpoint.PRODUCTS_LIST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.productsGet,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.PRODUCTS_GET, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { publicId } = parseBody(publicIdSchema, ctx.request)
                    const item = await rpc.productGet(tenantId, publicId)
                    if (item === null) throw new ProductRequestError(404, 'NOT_FOUND', '商品不存在')
                    return okResult(ctx.scope, { item }, ProductEndpoint.PRODUCTS_GET)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.productsUpsert,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.PRODUCTS_UPSERT, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const operator = ctx.scope.uid ?? 'system'
                    const input = parseBody(productUpsertSchema, ctx.request)
                    const { skus, attributes, ...rest } = input
                    const saved = await rpc.saveFull(
                        tenantId,
                        operator,
                        compactPayload(rest),
                        skus ?? null,
                        attributes ?? null,
                    )
                    return okResult(ctx.scope, { id: saved.id }, ProductEndpoint.PRODUCTS_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.productsDelete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.PRODUCTS_DELETE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.productDelete(tenantId, id)
                    return okResult(ctx.scope, data, ProductEndpoint.PRODUCTS_DELETE)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.productsStatus,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.PRODUCTS_STATUS, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(productStatusSchema, ctx.request)
                    const data = await rpc.productStatus(tenantId, input.id, input.status)
                    return okResult(ctx.scope, data, ProductEndpoint.PRODUCTS_STATUS)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.productsClone,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.PRODUCTS_CLONE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.productClone(tenantId, id)
                    return okResult(ctx.scope, data, ProductEndpoint.PRODUCTS_CLONE)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.productsPriceLogs,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.PRODUCTS_PRICE_LOGS, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(productPriceLogsSchema, ctx.request)
                    const result = await rpc.priceLogs(tenantId, input.id ?? null, input.page, input.pageSize)
                    return okResult(
                        ctx.scope,
                        {
                            ...result,
                            page: input.page,
                            pageSize: input.pageSize,
                        },
                        ProductEndpoint.PRODUCTS_PRICE_LOGS,
                    )
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.productsAttributesSet,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.PRODUCTS_ATTRIBUTES_SET, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(productAttributeSetSchema, ctx.request)
                    const data = await rpc.spuAttributeSet(tenantId, input.id, input.items)
                    return okResult(ctx.scope, data, ProductEndpoint.PRODUCTS_ATTRIBUTES_SET)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.productsAftersaleGet,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.PRODUCTS_AFTERSALE_GET, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.spuAftersaleGet(tenantId, id)
                    if (data === null) throw new ProductRequestError(404, 'NOT_FOUND', '商品不存在')
                    return okResult(ctx.scope, data, ProductEndpoint.PRODUCTS_AFTERSALE_GET)
                }),
        },
    ]
}
