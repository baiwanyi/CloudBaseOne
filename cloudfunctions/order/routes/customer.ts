/**
 * 订单域顾客态路由：按 scene_token 推导顾客身份，查询本人订单/售后并提交售后申请。
 * 复用约定：复用 customer_* 与 after_sale_submit RPC，入参经 zod 校验与 publicGuards 限流。
 * 关键约束：强制按 (tenant_id, customer_id) 归属；售后申请人与后台审批人分离；7 天售后期与幂等由服务端 RPC 强制。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { SceneCustomerError, type SceneCustomerVerifier } from '@packages/fn'
import { handleRoute, ORDER_PATHS, publicGuards, type OrderRoute } from './shared'
import type { OrderRpc } from '../lib/rpc'
import { okResult, OrderRequestError, type OrderPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const authSchema = z.object({
    sceneToken: z.string().regex(/^[a-f0-9]{64}$/u, '场景令牌格式不合法'),
    wxLoginCode: z.string().trim().min(1).max(128),
})
const ordersSchema = authSchema.extend({
    status: z.enum(['PENDING_PAY', 'PENDING_SHIP', 'SHIPPED', 'COMPLETED', 'CANCELLED', 'REFUNDING', 'REFUNDED']).optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(50).default(20),
})
const afterSaleListSchema = authSchema.extend({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(50).default(20),
})
const afterSaleSubmitSchema = authSchema.extend({
    orderId: z.number().int().positive(),
    type: z.enum(['REFUND_ONLY', 'RETURN_REFUND']),
    reason: z.string().trim().min(1, '售后原因不能为空').max(512),
})

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    rawBody: string,
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new OrderRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}

async function requireCustomer(
    verifier: SceneCustomerVerifier,
    tenantId: number,
    input: { sceneToken: string; wxLoginCode: string },
) {
    try {
        return await verifier({ tenantId, sceneToken: input.sceneToken, wxLoginCode: input.wxLoginCode })
    } catch (error) {
        if (error instanceof SceneCustomerError) {
            throw new OrderRequestError(error.status, error.code, error.message)
        }
        throw error
    }
}

export function createCustomerRoutes(
    rpc: Pick<OrderRpc, 'customerOrders' | 'customerAfterSales' | 'afterSaleSubmit'>,
    verifier: SceneCustomerVerifier,
): readonly OrderRoute[] {
    const guards = publicGuards()
    return [
        {
            method: 'POST',
            path: ORDER_PATHS.customerOrders,
            guards,
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, 'public.mall.orders', async () => {
                    const input = parseBody(ordersSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.customerOrders(
                        customer.tenantId,
                        customer.customerId,
                        input.status ?? null,
                        input.page,
                        input.pageSize,
                    )
                    return okResult(ctx.scope, data, 'public.mall.orders')
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.customerAfterSaleList,
            guards,
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, 'public.mall.after-sale.list', async () => {
                    const input = parseBody(afterSaleListSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.customerAfterSales(
                        customer.tenantId,
                        customer.customerId,
                        input.page,
                        input.pageSize,
                    )
                    return okResult(ctx.scope, data, 'public.mall.after-sale.list')
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.customerAfterSaleSubmit,
            guards,
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, 'public.mall.after-sale.submit', async () => {
                    const input = parseBody(afterSaleSubmitSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.afterSaleSubmit(customer.tenantId, {
                        orderId: input.orderId,
                        customerId: customer.customerId,
                        type: input.type,
                        reason: input.reason,
                        submitBy: `customer:${customer.customerId}`,
                    })
                    return okResult(ctx.scope, data, 'public.mall.after-sale.submit')
                }),
        },
    ]
}
