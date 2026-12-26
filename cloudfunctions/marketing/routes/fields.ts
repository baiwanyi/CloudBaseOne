/**
 * 营销活动接口字段校验：以 zod schema 声明入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400；
 * 金额上限复用 @packages/shared-utils/amount 的 MAX_AMOUNT_CENTS。
 * 关键约束：优惠金额一律服务端重算，前端只提交使用意图；规则键白名单与数据库一致。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { MAX_AMOUNT_CENTS } from '@packages/shared-utils/amount'
import { MarketingRequestError } from '../lib/response'

/** 活动列表查询 */
export const promotionListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})

/** 活动规则白名单：金额整数分，折扣千分比整数 */
export const promotionRulesSchema = z
    .object({
        minAmountCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS).optional(),
        minQuantity: z.number().int().min(1).max(9999).optional(),
        discountCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS).optional(),
        discountRateMilli: z.number().int().min(1).max(999).optional(),
        giftAmountCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS).optional(),
    })
    .strict()

/** 活动保存入参 */
export const promotionUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    type: z.enum(['FULL_REDUCTION', 'FULL_DISCOUNT', 'FREE_SHIPPING', 'RECHARGE_GIFT']),
    name: z.string().trim().min(1).max(64),
    rules: promotionRulesSchema,
    startAt: z.string().trim().min(1).max(40),
    endAt: z.string().trim().min(1).max(40),
    status: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
    priority: z.number().int().min(-1000).max(1000).optional(),
})

/** 优惠叠加重算入参 */
export const promotionCalcSchema = z.object({
    orderId: z.number().int().positive().optional(),
    goodsAmountCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS),
    quantity: z.number().int().min(1).max(9999).optional(),
    freightFeeCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS).optional(),
    couponDiscountCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS).optional(),
    pointRedeemCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS).optional(),
    employeeDiscountRateMilli: z.number().int().min(0).max(1000).optional(),
    roundCents: z.number().int().min(0).max(99).optional(),
})

/** 结算落库入参：必须提供订单号用于命中日志幂等 */
export const promotionApplySchema = promotionCalcSchema.extend({
    orderId: z.number().int().positive(),
})

/** 解析请求体并按 schema 校验，首个非法字段归一为 400 */
export function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new MarketingRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}
