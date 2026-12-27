/**
 * 优惠券管理服务端点：封装模板列表/保存、手动发放、统计与顾客券查询。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /member 管理端点，响应已由 V4 包络解包。
 * 关键约束：内部领券/核销/回退/过期端点仅服务端调用，不暴露到前端服务层。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    CouponGrantInput,
    CouponGrantResult,
    CouponMyListInput,
    CouponMyListResult,
    CouponStatsResult,
    CouponTemplateInput,
    CouponTemplateListResult,
} from '../../../../cloudfunctions/member/member.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/member', path, Object.fromEntries(Object.entries(body)))
}

export const couponService = {
    listTemplates: (input: { page?: number; pageSize?: number } = {}): Promise<CouponTemplateListResult> =>
        call('/coupon/template/list', input),
    upsertTemplate: (input: CouponTemplateInput): Promise<{ id: number; name: string; status: number }> =>
        call('/coupon/template/upsert', input),
    issue: (input: CouponGrantInput): Promise<CouponGrantResult> => call('/coupon/issue', input),
    stats: (): Promise<CouponStatsResult> => call('/coupon/stats'),
    myList: (input: CouponMyListInput): Promise<CouponMyListResult> => call('/coupon/my/list', input),
}
