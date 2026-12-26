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
    channel: z.enum(['POS', 'DELIVERY', 'MALL']).optional(),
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
    channel: z.enum(['POS', 'DELIVERY', 'MALL']).optional(),
    agentId: z.number().int().positive().optional(),
    sceneId: z.number().int().positive().optional(),
    keyword: z.string().trim().max(64).optional(),
})

/** 商城收货地址快照：手机号最小必要校验，不记录额外个人信息 */
export const mallAddressSchema = z.object({
    receiver: z.string().trim().min(1, '收货人不能为空').max(64),
    phone: z.string().trim().regex(/^[0-9+\- ]{5,32}$/, '收货手机号不合法'),
    region: z.string().trim().max(128).default(''),
    detail: z.string().trim().min(1, '详细地址不能为空').max(256),
})

/** 商城购物车行：本地缓存，服务端重算价格与库存 */
const mallItemsSchema = z
    .array(
        z.object({
            skuId: z.number().int().positive(),
            quantity: z.number().int().min(1, '购买数量必须大于 0').max(999),
        }),
    )
    .min(1, '购物车至少需要一件商品')
    .max(50)

/** 商城结算试算入参：地址 ID 与地址快照二选一 */
export const mallCheckoutSchema = z
    .object({
        sceneCode: z.string().trim().regex(/^[A-Za-z0-9_-]{4,32}$/, '场景码不合法'),
        customerId: z.number().int().positive(),
        addressId: z.number().int().positive().optional(),
        address: mallAddressSchema.optional(),
        items: mallItemsSchema,
    })
    .refine((value) => value.addressId !== undefined || value.address !== undefined, {
        message: '收货地址不能为空',
    })

/** 商城下单入参：在结算试算基础上补订单号与备注 */
export const mallOrderCreateSchema = mallCheckoutSchema.and(
    z.object({
        orderNo: z.string().trim().min(1, '订单号不能为空').max(64),
        remark: z.string().trim().max(512).nullable().optional(),
    }),
)

/** 售后审核队列查询 */
export const afterSaleListSchema = z.object({
    status: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})

/** 售后申请入参：submitBy 由服务端会话推导，不接受请求体指定 */
export const afterSaleSubmitSchema = z.object({
    orderId: z.number().int().positive(),
    customerId: z.number().int().positive(),
    type: z.enum(['REFUND_ONLY', 'RETURN_REFUND']),
    reason: z.string().trim().min(1, '售后原因不能为空').max(512),
})

/** 售后审核入参 */
export const afterSaleAuditSchema = z.object({
    id: z.number().int().positive(),
    approved: z.boolean(),
})

/** 收银折扣权限配置入参 */
export const posPolicyUpsertSchema = z.object({
    storeId: z.number().int().positive().nullable().optional(),
    roleCode: z.enum(['platform_admin', 'tenant_owner', 'store_manager', 'cashier', 'finance', 'support']),
    maxItemDiscountMilli: z.number().int().min(0).max(1000).default(0),
    maxOrderDiscountMilli: z.number().int().min(0).max(1000).default(0),
    maxRoundCents: z.number().int().min(0).max(99).default(0),
    status: z.union([z.literal(0), z.literal(1)]).optional(),
})

/** 收银应付试算入参 */
export const posCheckoutPreviewSchema = z.object({
    storeId: z.number().int().positive().nullable().optional(),
    roleCode: z.enum(['platform_admin', 'tenant_owner', 'store_manager', 'cashier', 'finance', 'support']),
    scanMode: z.enum(['SCAN', 'PRESENT']).optional(),
    orderDiscountMilli: z.number().int().min(0).max(1000).optional(),
    roundCents: z.number().int().min(0).max(99).optional(),
    items: z
        .array(
            z.object({
                skuId: z.number().int().positive(),
                quantity: z.number().int().min(1).max(999),
                itemDiscountMilli: z.number().int().min(0).max(1000).optional(),
            }),
        )
        .min(1)
        .max(50),
})

/** 二次授权申请与审批入参 */
export const posAuthorizationRequestSchema = z.object({
    orderNo: z.string().trim().min(1).max(64),
    requestedBy: z.string().trim().min(1).max(128),
    payload: z.record(z.string(), z.unknown()).optional(),
})
export const posAuthorizationDecideSchema = z.object({
    orderNo: z.string().trim().min(1).max(64),
    approved: z.boolean(),
    authorizedBy: z.string().trim().min(1).max(128),
    authorizerRole: z.enum(['tenant_owner', 'platform_admin']),
})

/** 桌台列表与维护入参 */
export const tableListSchema = z.object({ storeId: z.number().int().positive().nullable().optional() })
export const tableUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    storeId: z.number().int().positive(),
    code: z.string().trim().regex(/^[A-Za-z0-9_-]{2,32}$/u),
    name: z.string().trim().min(1).max(64),
    seats: z.number().int().min(1).max(100).optional(),
    status: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
})
export const tableOpenSchema = z.object({
    tableId: z.number().int().positive(),
    orderNo: z.string().trim().min(1).max(64),
    reserveSlot: z.string().trim().max(32).nullable().optional(),
    mainOrderId: z.number().int().positive().nullable().optional(),
})
export const tableAddItemsSchema = z.object({
    orderId: z.number().int().positive(),
    items: z
        .array(
            z.object({
                skuId: z.number().int().positive(),
                quantity: z.number().int().min(1).max(999),
            }),
        )
        .min(1)
        .max(50),
})
export const tableMergeSchema = z.object({
    mainOrderId: z.number().int().positive(),
    childOrderId: z.number().int().positive(),
})
export const tableIdSchema = z.object({ tableId: z.number().int().positive() })
export const tableReservationSchema = z.object({
    tableId: z.number().int().positive(),
    customerId: z.number().int().positive().nullable().optional(),
    reserveAt: z.string().trim().min(1).max(40),
    status: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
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
