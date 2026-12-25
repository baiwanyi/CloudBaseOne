/**
 * 商品域公开只读路由：供小程序等外部程序读取启用分类、品牌、上架商品、详情与属性。
 * 复用约定：免会话，仅 publicGuards 限流与租户解析；状态过滤与字段白名单由公开 RPC 强制。
 * 关键约束：仅返回 status=1 的上架/启用数据与公开 DTO，不返回内部字段或管理接口。
 */
import { z } from 'zod'
import { parseBody } from './fields'
import { handleRoute, PRODUCT_PATHS, publicGuards, type ProductRoute } from './shared'
import type { ProductRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ProductPublicEndpoint } from '../../../modules/product/product.contracts'
import { okResult, ProductRequestError, type ProductPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const idSchema = z.object({ id: z.number().int().positive() })
const publicListSchema = z.object({
    page: z.number().int().min(1).max(100).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    categoryId: z.number().int().positive().optional(),
    brandId: z.number().int().positive().optional(),
    keyword: z.string().trim().max(100).optional(),
})

export function createPublicRoutes(rpc: ProductRpc): readonly ProductRoute[] {
    const guards = publicGuards()
    return [
        {
            method: 'POST',
            path: PRODUCT_PATHS.publicCategories,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductPublicEndpoint.CATEGORIES, async () => {
                    const items = await rpc.publicCategories(requireTenant(ctx.scope))
                    return okResult(ctx.scope, { items }, ProductPublicEndpoint.CATEGORIES)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.publicBrands,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductPublicEndpoint.BRANDS, async () => {
                    const items = await rpc.publicBrands(requireTenant(ctx.scope))
                    return okResult(ctx.scope, { items }, ProductPublicEndpoint.BRANDS)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.publicProductsList,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductPublicEndpoint.PRODUCTS_LIST, async () => {
                    const input = parseBody(publicListSchema, ctx.request)
                    const result = await rpc.publicProductsList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, result, ProductPublicEndpoint.PRODUCTS_LIST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.publicProductDetail,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductPublicEndpoint.PRODUCT_DETAIL, async () => {
                    const { id } = parseBody(idSchema, ctx.request)
                    const item = await rpc.publicProductGet(requireTenant(ctx.scope), id)
                    if (item === null) throw new ProductRequestError(404, 'NOT_FOUND', '商品不存在或已下架')
                    return okResult(ctx.scope, { item }, ProductPublicEndpoint.PRODUCT_DETAIL)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.publicAttributes,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductPublicEndpoint.ATTRIBUTES, async () => {
                    const items = await rpc.publicAttributes(requireTenant(ctx.scope))
                    return okResult(ctx.scope, { items }, ProductPublicEndpoint.ATTRIBUTES)
                }),
        },
    ]
}
