/**
 * 商品评价路由：审核队列、审核、商家回复、统计与公开评价列表。
 * 复用约定：入参经 zod 校验，数据经 ProductRpc；管理面用 product:read/update，公开面仅只读白名单。
 * 关键约束：审核人与回复操作人由会话推导；公开列表仅返回已通过评价且不泄露顾客与订单标识。
 */
import {
    parseBody,
    reviewAuditSchema,
    reviewListSchema,
    reviewPublicListSchema,
    reviewReplySchema,
    reviewStatsSchema,
} from './fields'
import { handleRoute, PRODUCT_PATHS, publicGuards, readGuards, writeGuards, type ProductRoute } from './shared'
import type { ProductRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ProductEndpoint, ProductPublicEndpoint } from '../../../modules/product/product.contracts'
import { okResult, type ProductPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createReviewRoutes(rpc: ProductRpc): readonly ProductRoute[] {
    return [
        {
            method: 'POST',
            path: PRODUCT_PATHS.reviewsList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.REVIEWS_LIST, async () => {
                    const input = parseBody(reviewListSchema, ctx.request)
                    const data = await rpc.reviewList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, ProductEndpoint.REVIEWS_LIST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.reviewsAudit,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.REVIEWS_AUDIT, async () => {
                    const input = parseBody(reviewAuditSchema, ctx.request)
                    const data = await rpc.reviewAudit(requireTenant(ctx.scope), {
                        ...input,
                        auditBy: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, ProductEndpoint.REVIEWS_AUDIT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.reviewsReply,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.REVIEWS_REPLY, async () => {
                    const input = parseBody(reviewReplySchema, ctx.request)
                    const data = await rpc.reviewReply(requireTenant(ctx.scope), {
                        ...input,
                        operator: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, ProductEndpoint.REVIEWS_REPLY)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.reviewsStats,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.REVIEWS_STATS, async () => {
                    const { spuId } = parseBody(reviewStatsSchema, ctx.request)
                    const data = await rpc.reviewStats(requireTenant(ctx.scope), spuId)
                    return okResult(ctx.scope, data, ProductEndpoint.REVIEWS_STATS)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.publicReviewsList,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductPublicEndpoint.REVIEWS_LIST, async () => {
                    const { spuId, limit } = parseBody(reviewPublicListSchema, ctx.request)
                    const items = await rpc.reviewPublicList(requireTenant(ctx.scope), spuId, limit)
                    return okResult(ctx.scope, { items }, ProductPublicEndpoint.REVIEWS_LIST)
                }),
        },
    ]
}
