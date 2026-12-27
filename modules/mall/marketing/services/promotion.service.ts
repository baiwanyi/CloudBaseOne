/**
 * 营销活动服务端点：封装活动列表与保存的会话鉴权调用。
 * 复用约定：经 @apps/utils 的 requestWithTenant 访问 /marketing 管理端点，响应已由 V4 包络解包。
 * 关键约束：内部优惠重算与结算落库端点仅服务端调用，不暴露到前端服务层。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    PromotionListInput,
    PromotionListResult,
    PromotionUpsertInput,
} from '../../../../cloudfunctions/marketing/marketing.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/marketing', path, Object.fromEntries(Object.entries(body)))
}

export const promotionService = {
    listPromotions: (input: PromotionListInput = {}): Promise<PromotionListResult> =>
        call('/promotion/list', input),
    upsertPromotion: (input: PromotionUpsertInput): Promise<{ id: number; name: string; status: number }> =>
        call('/promotion/upsert', input),
}
