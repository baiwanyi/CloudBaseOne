/**
 * 积分计费接口字段校验：以 zod schema 声明内部发放/预留/提交/回滚与管理面策略入参。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：业务只提交事件类型、用量与幂等键，不接收积分数量或单价；枚举与区间与 RPC 校验保持一致。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { CreditRequestError } from '../lib/response'

const keyPattern = /^[A-Za-z0-9_.:-]{1,128}$/u
const eventPattern = /^[a-z][a-z0-9_]{0,63}$/u

export const grantSchema = z.object({
    source: z.enum(['SUBSCRIPTION', 'CAMPAIGN', 'PACK', 'COMPENSATION', 'MIGRATION']),
    amount: z.number().int().min(1).max(100000000),
    idempotencyKey: z.string().trim().regex(keyPattern, '幂等键不合法'),
    expiresAt: z.number().int().positive().optional(),
    refId: z.string().trim().max(128).optional(),
    detail: z.record(z.string(), z.unknown()).optional(),
})

export const reserveSchema = z.object({
    eventType: z.string().trim().regex(eventPattern, '计费事件不合法'),
    units: z.number().int().min(1).max(1000000),
    idempotencyKey: z.string().trim().regex(keyPattern, '幂等键不合法'),
    refId: z.string().trim().max(128).optional(),
})

export const packApplySchema = z.object({
    packCode: z.string().trim().regex(/^[a-z0-9_]{2,32}$/u, '加量包编码不合法'),
    idempotencyKey: z.string().trim().regex(keyPattern, '幂等键不合法'),
    refId: z.string().trim().max(128).optional(),
})

export const consumeIdentifySchema = z
    .object({
        consumptionId: z.number().int().positive().optional(),
        idempotencyKey: z.string().trim().regex(keyPattern, '幂等键不合法').optional(),
    })
    .refine((value) => value.consumptionId !== undefined || value.idempotencyKey !== undefined, {
        message: '缺少消费记录标识',
    })

export const policyUpsertSchema = z.object({
    enabled: z.boolean().optional(),
    shortfallStrategy: z.enum(['STRICT', 'DEGRADED', 'GRACE']).optional(),
    overdraftLimit: z.number().int().min(0).max(100000000).optional(),
    alertThresholds: z.array(z.number().int().min(1).max(100)).max(10).optional(),
    priceMultipliers: z
        .record(z.string().regex(eventPattern, '计费事件不合法'), z.number().min(0.1).max(10))
        .optional(),
})

/** 积分活动领取入参 */
export const campaignClaimSchema = z.object({
    campaignCode: z.string().trim().regex(/^[A-Za-z0-9_-]{2,32}$/u),
    customerId: z.number().int().positive(),
})

/** 积分流水查询入参 */
export const creditLedgerListSchema = z.object({
    eventType: z.enum(['GRANT', 'RESERVE', 'COMMIT', 'RELEASE', 'ADJUST']).optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})

/** 趋势与导出入参 */
export const creditTrendSchema = z.object({ days: z.number().int().min(1).max(90).default(14) })
export const creditExportSchema = z.object({ limit: z.number().int().min(1).max(5000).default(1000) })

export function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new CreditRequestError(
        400,
        'PARAMS_INVALID',
        field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法',
    )
}
