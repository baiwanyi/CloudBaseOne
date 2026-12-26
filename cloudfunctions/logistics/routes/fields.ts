/**
 * 物流接口字段校验：以 zod schema 声明账号、运单与打印入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：错误文案为中文且不回显凭证；运单状态/履约方式/服务商/打印尺寸走白名单枚举。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { LogisticsRequestError } from '../lib/response'

export const PROVIDERS = ['WECHAT_EXPRESS', 'WECHAT_FLASH'] as const
export const FULFILLMENT_TYPES = ['EXPRESS', 'INSTANT', 'PICKUP', 'DINE_IN'] as const
export const DELIVERY_STATUSES = [
    'CREATED', 'PRINTED', 'PICKED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'REORDERED',
    'PRE_ORDER', 'WAITING_ACCEPT', 'ACCEPTED', 'DELIVERING', 'FINISHED', 'EXCEPTION', 'RETURN_CONFIRMED',
] as const
export const PRINT_SIZES = ['76x130', '100x150', 'A4'] as const

export const accountListSchema = z.object({
    provider: z.enum(PROVIDERS).optional(),
})

export const accountUpsertSchema = z.object({
    provider: z.enum(PROVIDERS),
    courierCode: z.string().trim().max(64).optional(),
    accountNo: z.string().trim().min(1, '物流账号不能为空').max(128),
    credential: z.string().trim().min(1, '物流凭证不能为空').max(512),
    status: z.union([z.literal(0), z.literal(1)]).optional(),
})

export const accountUnbindSchema = z.object({ id: z.number().int().positive() })

export const deliveryListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    orderId: z.number().int().positive().optional(),
    status: z.enum(DELIVERY_STATUSES).optional(),
    provider: z.enum(PROVIDERS).optional(),
    keyword: z.string().trim().max(64).optional(),
})

export const deliveryGetSchema = z.object({ id: z.number().int().positive() })

export const deliveryCreateSchema = z.object({
    orderId: z.number().int().positive(),
    fulfillmentType: z.enum(FULFILLMENT_TYPES).optional(),
    provider: z.enum(PROVIDERS),
    waybillNo: z.string().trim().max(96).nullable().optional(),
    flashOrderNo: z.string().trim().max(128).nullable().optional(),
    courierCode: z.string().trim().max(64).nullable().optional(),
})

export const deliveryTransitionSchema = z.object({
    id: z.number().int().positive(),
    status: z.enum(DELIVERY_STATUSES),
    tracking: z.record(z.string(), z.unknown()).nullable().optional(),
})

export const printRecordListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    waybillNo: z.string().trim().max(96).optional(),
    status: z.enum(['SUCCESS', 'FAILED']).optional(),
})

export const printRecordCreateSchema = z.object({
    waybillNo: z.string().trim().min(1, '运单号不能为空').max(96),
    printSize: z.enum(PRINT_SIZES),
    printTemplate: z.string().trim().max(64).optional(),
    batchId: z.string().trim().max(64).nullable().optional(),
    status: z.enum(['SUCCESS', 'FAILED']).optional(),
})

export const callbackSchema = z
    .object({
        waybillNo: z.string().trim().min(1, '运单号不能为空').max(96).optional(),
        flashOrderNo: z.string().trim().min(1, '配送单号不能为空').max(128).optional(),
        eventId: z.string().trim().regex(/^[A-Za-z0-9_.:-]{1,128}$/u, '事件标识不合法').optional(),
        status: z.enum(DELIVERY_STATUSES).optional(),
        tracking: z.record(z.string(), z.unknown()).optional(),
    })
    .refine((value) => value.waybillNo !== undefined || value.flashOrderNo !== undefined, {
        message: '缺少运单号或配送单号',
    })

export function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new LogisticsRequestError(
        400,
        'PARAMS_INVALID',
        field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法',
    )
}
