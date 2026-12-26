/**
 * 支付体系接口字段校验：拒绝任何金额字段的统一下单入参，金额统一以整数分传输。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：统一下单只接受 orderId 与 channel；配置变更必须二次确认且银行卡只存后四位。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { PaymentRequestError } from '../lib/response'

/** 主键入参 */
export const idOnlySchema = z.object({ id: z.number().int().positive() })

/** 支付记录列表查询 */
export const paymentListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    status: z.enum(['PENDING', 'PAYING', 'PAID', 'CLOSED', 'REFUNDED', 'MANUAL_REVIEW']).optional(),
    channel: z.enum(['WECHAT', 'ALIPAY']).optional(),
    keyword: z.string().trim().max(64).optional(),
})

/** 统一下单：仅接受订单 ID 与渠道，拒绝金额字段 */
export const unifiedOrderSchema = z
    .object({
        orderId: z.number().int().positive(),
        channel: z.enum(['WECHAT', 'ALIPAY']).optional(),
    })
    .strict()

/** 支付查询入参 */
export const paymentQuerySchema = z.object({
    outTradeNo: z.string().trim().min(1).max(64),
})

/** 退款申请入参：金额单位分，由服务端累计校验 */
export const refundApplySchema = z.object({
    paymentId: z.number().int().positive(),
    amountCents: z.number().int().positive(),
    reason: z.string().trim().min(1, '退款原因不能为空').max(256),
})

/** 退款审批入参：申请人与审批人由服务端校验分离 */
export const refundAuditSchema = z.object({
    id: z.number().int().positive(),
    approved: z.boolean(),
    remark: z.string().trim().max(256).nullable().optional(),
})

/** 退款列表查询 */
export const refundListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    status: z.enum(['APPLY', 'AUDITED', 'SUCCESS', 'FAILED']).optional(),
})

/** 对账差异列表查询 */
export const reconciliationListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    status: z.enum(['OPEN', 'RESOLVED', 'IGNORED']).optional(),
})

/** 对账差异处理入参：仅允许将待处理项标记为已处理或已忽略 */
export const reconciliationResolveSchema = z.object({
    id: z.number().int().positive(),
    status: z.enum(['RESOLVED', 'IGNORED']),
    note: z.string().trim().max(512).nullable().optional(),
})

/** 支付接入配置更新入参 */
export const configUpdateSchema = z.object({
    accessMode: z.enum(['MP_MERCHANT', 'TENANT_MP_AUTH', 'OWN_MCH']),
    bankCardLast4: z
        .string()
        .regex(/^\d{4}$/, '仅允许保存银行卡后四位')
        .nullable()
        .optional(),
    bankName: z.string().trim().max(64).nullable().optional(),
    settlementStatus: z.enum(['PENDING_VERIFY', 'ACTIVE', 'UNBOUND']).optional(),
    isConfirmed: z.literal(true, '配置变更必须二次确认'),
})

/** 超时关单扫描上限 */
export const timeoutCloseSchema = z.object({
    limit: z.number().int().min(1).max(500).default(100),
})

/** 解析请求体并按 schema 校验 */
export function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new PaymentRequestError(
        400,
        'PARAMS_INVALID',
        field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法',
    )
}
