/**
 * 优惠券管理页表单类型：声明模板与发放表单的 zod 校验规则。
 * 复用约定：与后端 routes/fields.ts 的字段白名单保持一致；折扣率用字符串避免浮点误差。
 * 关键约束：金额整数分，起止时间必填且结束晚于开始。
 */
import { z } from 'zod'

const amount = z.number().int().min(0).max(1000000000)

export const templateFormSchema = z
    .object({
        type: z.enum(['FULL_REDUCTION', 'DISCOUNT', 'NEWCOMER', 'FREIGHT']),
        name: z.string().trim().min(1, '模板名称不能为空').max(64),
        valueCents: z.number().int().min(0).max(1000000000),
        discountRate: z.string().regex(/^(0\.[0-9]{1,4}|1(\.0{1,4})?)$/u, '折扣率须在 0~1 之间'),
        minAmountCents: amount,
        totalCount: z.number().int().min(1).max(1000000),
        perUserLimit: z.number().int().min(1).max(100),
        startAt: z.string().trim().min(1, '开始时间不能为空'),
        endAt: z.string().trim().min(1, '结束时间不能为空'),
        sceneCode: z.string().trim().regex(/^[A-Za-z0-9_-]{4,32}$/u).optional(),
        status: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    })
    .refine((value) => value.startAt < value.endAt, { message: '结束时间必须晚于开始时间' })

export type TemplateFormValues = z.infer<typeof templateFormSchema>

export const issueFormSchema = z.object({
    templateId: z.number().int().positive(),
    customerId: z.number().int().positive('顾客 ID 必须为正整数'),
    receiveBatch: z.string().trim().min(1, '幂等批次不能为空').max(64),
})

export type IssueFormValues = z.infer<typeof issueFormSchema>

export const TEMPLATE_TYPE_LABELS: Readonly<Record<TemplateFormValues['type'], string>> = {
    FULL_REDUCTION: '满减',
    DISCOUNT: '折扣',
    NEWCOMER: '新人券',
    FREIGHT: '包邮',
}

export const TEMPLATE_STATUS_LABELS: Readonly<Record<0 | 1 | 2 | 3, string>> = {
    0: '草稿',
    1: '生效',
    2: '已过期',
    3: '停用',
}
