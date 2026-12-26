/**
 * 订单履约接口字段校验：以 zod schema 声明入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：错误文案为中文且不回显原始值；分页上限固定。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { OrderRequestError } from '../lib/response'

/** 主键入参 */
export const idOnlySchema = z.object({ id: z.number().int().positive() })

/** 订单列表查询 */
export const orderListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    status: z
        .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7)])
        .optional(),
    agentId: z.number().int().positive().optional(),
    sceneId: z.number().int().positive().optional(),
    keyword: z.string().trim().max(64).optional(),
})

/** 订单创建入参：orderNo 用于库存扣减与重试幂等 */
export const orderCreateSchema = z.object({
    orderNo: z.string().trim().min(1, '订单号不能为空').max(64),
    storeId: z.number().int().positive().nullable().optional(),
    sceneId: z.number().int().positive().nullable().optional(),
    agentId: z.number().int().positive().nullable().optional(),
    sharerId: z.number().int().positive().nullable().optional(),
    items: z
        .array(
            z.object({
                skuId: z.number().int().positive(),
                quantity: z.number().int().min(1, '购买数量必须大于 0').max(999),
            }),
        )
        .min(1, '订单至少需要一件商品')
        .max(50),
    receiverName: z.string().trim().min(1, '收货人不能为空').max(32),
    receiverPhone: z.string().trim().min(1, '收货手机号不能为空').max(20),
    receiverAddr: z.string().trim().min(1, '收货地址不能为空').max(512),
    remark: z.string().trim().max(512).nullable().optional(),
})

/** 订单状态流转入参 */
export const orderTransitionSchema = z.object({
    id: z.number().int().positive(),
    status: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7)]),
    remark: z.string().trim().max(256).nullable().optional(),
})

/** 订单导出筛选入参：与列表筛选一致但不分页 */
export const orderExportSchema = z.object({
    status: z
        .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7)])
        .optional(),
    agentId: z.number().int().positive().optional(),
    sceneId: z.number().int().positive().optional(),
    keyword: z.string().trim().max(64).optional(),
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
    throw new OrderRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}
