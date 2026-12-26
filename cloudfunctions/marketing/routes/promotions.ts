/**
 * 营销活动路由：活动列表/保存与内部优惠重算/结算落库。
 * 复用约定：入参经 zod 校验，数据经 RPC 端口；管理面用 promotion:read/manage，内部面用内部密钥。
 * 关键约束：优惠金额一律服务端按固定叠加顺序重算，前端仅提交活动配置与结算意图。
 */
import { parseBody, promotionApplySchema, promotionCalcSchema, promotionListSchema, promotionUpsertSchema } from './fields'
import { handleRoute, MARKETING_PATHS, internalGuards, readGuards, writeGuards, type MarketingRoute } from './shared'
import type { MarketingRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { MarketingEndpoint } from '../../../modules/marketing/marketing.contracts'
import { okResult, type MarketingPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createPromotionRoutes(rpc: MarketingRpc): readonly MarketingRoute[] {
    return [
        {
            method: 'POST',
            path: MARKETING_PATHS.promotionList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.PROMOTION_LIST, async () => {
                    const input = parseBody(promotionListSchema, ctx.request)
                    const data = await rpc.promotionList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MarketingEndpoint.PROMOTION_LIST)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.promotionUpsert,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.PROMOTION_UPSERT, async () => {
                    const input = parseBody(promotionUpsertSchema, ctx.request)
                    const data = await rpc.promotionUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MarketingEndpoint.PROMOTION_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.internalPromotionCalc,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.INTERNAL_PROMOTION_CALC, async () => {
                    const input = parseBody(promotionCalcSchema, ctx.request)
                    const data = await rpc.promotionCalc(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MarketingEndpoint.INTERNAL_PROMOTION_CALC)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.internalPromotionApply,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.INTERNAL_PROMOTION_APPLY, async () => {
                    const input = parseBody(promotionApplySchema, ctx.request)
                    const data = await rpc.promotionApply(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MarketingEndpoint.INTERNAL_PROMOTION_APPLY)
                }),
        },
    ]
}
