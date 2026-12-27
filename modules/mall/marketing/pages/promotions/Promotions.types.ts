/**
 * 营销活动页表单类型：声明活动保存表单的 zod 校验规则。
 * 复用约定：与后端 routes/fields.ts 的规则白名单一致；折扣比例用千分比整数。
 * 关键约束：金额整数分，起止时间必填且结束晚于开始。
 */
import { z } from 'zod'

export const promotionFormSchema = z
    .object({
        type: z.enum(['FULL_REDUCTION', 'FULL_DISCOUNT', 'FREE_SHIPPING', 'RECHARGE_GIFT']),
        name: z.string().trim().min(1, '活动名称不能为空').max(64),
        minAmountCents: z.number().int().min(0).max(1000000000),
        discountCents: z.number().int().min(0).max(1000000000),
        discountRateMilli: z.number().int().min(1).max(999),
        giftAmountCents: z.number().int().min(0).max(1000000000),
        minQuantity: z.number().int().min(1).max(9999),
        startAt: z.string().trim().min(1, '开始时间不能为空'),
        endAt: z.string().trim().min(1, '结束时间不能为空'),
        priority: z.number().int().min(-1000).max(1000),
        status: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    })
    .refine((value) => value.startAt < value.endAt, { message: '结束时间必须晚于开始时间' })

export type PromotionFormValues = z.infer<typeof promotionFormSchema>

export const PROMOTION_TYPE_LABELS: Readonly<Record<PromotionFormValues['type'], string>> = {
    FULL_REDUCTION: '满减',
    FULL_DISCOUNT: '满折',
    FREE_SHIPPING: '包邮',
    RECHARGE_GIFT: '充值赠送',
}

export const PROMOTION_STATUS_LABELS: Readonly<Record<0 | 1 | 2 | 3 | 4, string>> = {
    0: '草稿',
    1: '排期',
    2: '生效',
    3: '已结束',
    4: '停用',
}
