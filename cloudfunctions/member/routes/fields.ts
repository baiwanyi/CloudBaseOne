/**
 * 会员接口字段校验：以 zod schema 声明入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400；
 * 金额上限复用 @packages/shared-utils/amount 的 MAX_AMOUNT_CENTS。
 * 关键约束：错误文案为中文且不回显原始值；分页上限固定；openid 白名单与数据库 RPC 保持一致。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { MAX_AMOUNT_CENTS } from '@packages/shared-utils/amount'
import { MemberRequestError } from '../lib/response'

const openidSchema = z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/u, 'openid 不合法')
const nullableText = (max: number) => z.string().trim().max(max).nullable().optional()
const ledgerSupported = z.enum(['growth', 'point', 'wallet'])
const pointLimit = 999_999_999

export const memberListSchema = z.object({
    keyword: z.string().trim().max(64).optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})

export const memberIdSchema = z.object({
    id: z.number().int().positive(),
})

export const memberLedgerListSchema = z.object({
    customerId: z.number().int().positive(),
    ledger: ledgerSupported,
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})

export const customerResolveSchema = z.object({
    openid: openidSchema,
})

export const customerUpsertSchema = z.object({
    openid: openidSchema,
    unionId: nullableText(128),
    nickname: z.string().trim().max(64).optional(),
    avatar: nullableText(512),
    phone: nullableText(512),
    birthday: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/u, '出生日期格式须为 YYYY-MM-DD')
        .nullable()
        .optional(),
    status: z.union([z.literal(0), z.literal(1)]).optional(),
})

export const growthApplySchema = z.object({
    customerId: z.number().int().positive(),
    orderId: z.number().int().positive().nullable().optional(),
    type: z.enum(['EARN', 'REFUND_REVERSE', 'ADJUST']),
    changeAmount: z.number().int().min(-pointLimit).max(pointLimit),
    refundNo: nullableText(64),
    operator: nullableText(128),
})

export const pointApplySchema = z.object({
    customerId: z.number().int().positive(),
    orderId: z.number().int().positive().nullable().optional(),
    type: z.enum(['EARN', 'USE', 'EXPIRE', 'REFUND_REVERSE', 'ADJUST']),
    changeAmount: z.number().int().min(-pointLimit).max(pointLimit),
    validUntil: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .refine((value) => !Number.isNaN(Date.parse(value)), '积分有效期不合法')
        .nullable()
        .optional(),
    refundNo: nullableText(64),
    operator: nullableText(128),
})

export const walletApplySchema = z.object({
    customerId: z.number().int().positive(),
    orderId: z.number().int().positive().nullable().optional(),
    type: z.enum(['RECHARGE', 'CONSUME', 'REFUND', 'BONUS', 'ADJUST', 'REVERSE']),
    amountCents: z.number().int().min(-MAX_AMOUNT_CENTS).max(MAX_AMOUNT_CENTS).optional(),
    bonusAmountCents: z.number().int().min(-MAX_AMOUNT_CENTS).max(MAX_AMOUNT_CENTS).optional(),
    refundNo: nullableText(64),
    operator: nullableText(128),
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
    throw new MemberRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}
