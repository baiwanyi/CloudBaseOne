/**
 * 商品评价服务端点：封装审核队列、审核、商家回复与统计查询。
 * 复用约定：经 @apps/utils 的 requestWithTenant 访问 /product 管理端点，响应已由 V4 包络解包。
 * 关键约束：审核人与回复操作人由服务端会话推导，本服务不维护认证状态。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    ReviewAuditInput,
    ReviewListInput,
    ReviewListResult,
    ReviewReplyInput,
    ReviewStatsResult,
} from '../../../../cloudfunctions/product/product.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/product', path, Object.fromEntries(Object.entries(body)))
}

export const reviewService = {
    listReviews: (input: ReviewListInput): Promise<ReviewListResult> => call('/reviews/list', input),
    auditReview: (input: ReviewAuditInput): Promise<{ id: number; status: number }> =>
        call('/reviews/audit', input),
    replyReview: (input: ReviewReplyInput): Promise<{ reviewId: number; content: string }> =>
        call('/reviews/reply', input),
    getStats: (spuId: number): Promise<ReviewStatsResult> => call('/reviews/stats', { spuId }),
}
