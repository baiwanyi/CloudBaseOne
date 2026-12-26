/**
 * 商城公开路由：供小程序与前端匿名读取商城首页、分类检索与商品详情（仅商城可见上架商品）。
 * 复用约定：免会话，仅 publicGuards 限流与租户解析；数据过滤、字段白名单与空态由 mall_* RPC 强制。
 * 关键约束：不接收租户参数；响应不暴露 SPU/SKU 编码与成本；无数据时透传统一 empty 与 emptyReason。
 */
import {
    mallAddressDeleteSchema,
    mallAddressListSchema,
    mallAddressUpsertSchema,
    mallCategoryQuerySchema,
    mallDetailSchema,
    mallFreightTemplateUpsertSchema,
    mallHomeQuerySchema,
    parseBody,
} from './fields'
import {
    compactPayload,
    handleRoute,
    memberReadGuards,
    memberWriteGuards,
    PRODUCT_PATHS,
    publicGuards,
    readGuards,
    writeGuards,
    type ProductRoute,
} from './shared'
import type { ProductRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { MallAdminEndpoint, MallPublicEndpoint } from '../../../modules/mall/mall.contracts'
import { okResult, type ProductPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createMallRoutes(rpc: ProductRpc): readonly ProductRoute[] {
    const guards = publicGuards()
    return [
        {
            method: 'POST',
            path: PRODUCT_PATHS.publicMallHome,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, MallPublicEndpoint.HOME, async () => {
                    const input = parseBody(mallHomeQuerySchema, ctx.request)
                    const data = await rpc.mallHome(requireTenant(ctx.scope), compactPayload(input))
                    return okResult(ctx.scope, data, MallPublicEndpoint.HOME)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.publicMallCategory,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, MallPublicEndpoint.CATEGORY, async () => {
                    const input = parseBody(mallCategoryQuerySchema, ctx.request)
                    const data = await rpc.mallCategory(requireTenant(ctx.scope), compactPayload(input))
                    return okResult(ctx.scope, data, MallPublicEndpoint.CATEGORY)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.publicMallDetail,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, MallPublicEndpoint.DETAIL, async () => {
                    const { spuId } = parseBody(mallDetailSchema, ctx.request)
                    const data = await rpc.mallDetail(requireTenant(ctx.scope), spuId)
                    return okResult(ctx.scope, data, MallPublicEndpoint.DETAIL)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.mallFreightList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, MallAdminEndpoint.FREIGHT_LIST, async () => {
                    const data = await rpc.mallFreightTemplateList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, MallAdminEndpoint.FREIGHT_LIST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.mallFreightUpsert,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, MallAdminEndpoint.FREIGHT_UPSERT, async () => {
                    const input = parseBody(mallFreightTemplateUpsertSchema, ctx.request)
                    const data = await rpc.mallFreightTemplateUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MallAdminEndpoint.FREIGHT_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.mallAddressList,
            guards: memberReadGuards(),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, MallAdminEndpoint.ADDRESS_LIST, async () => {
                    const { customerId } = parseBody(mallAddressListSchema, ctx.request)
                    const data = await rpc.customerAddressList(requireTenant(ctx.scope), customerId)
                    return okResult(ctx.scope, data, MallAdminEndpoint.ADDRESS_LIST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.mallAddressUpsert,
            guards: memberWriteGuards(),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, MallAdminEndpoint.ADDRESS_UPSERT, async () => {
                    const input = parseBody(mallAddressUpsertSchema, ctx.request)
                    const data = await rpc.customerAddressUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MallAdminEndpoint.ADDRESS_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.mallAddressDelete,
            guards: memberWriteGuards(),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, MallAdminEndpoint.ADDRESS_DELETE, async () => {
                    const input = parseBody(mallAddressDeleteSchema, ctx.request)
                    const data = await rpc.customerAddressDelete(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MallAdminEndpoint.ADDRESS_DELETE)
                }),
        },
    ]
}
