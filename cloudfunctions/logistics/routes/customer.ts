/**
 * 物流域顾客态路由：按 scene_token 推导顾客身份并校验订单归属后返回脱敏轨迹。
 * 复用约定：复用 mall_customer_logistics RPC 与 publicGuards，入参经 zod 校验。
 * 关键约束：不返回 openid、完整手机号与骑手联系方式；订单不属于当前顾客一律 404。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { SceneCustomerError, type SceneCustomerVerifier } from '@packages/fn'
import { handleRoute, LOGISTICS_PATHS, publicGuards, type LogisticsRoute } from './shared'
import type { LogisticsRpc } from '../lib/rpc'
import { LogisticsRequestError, okResult, type LogisticsPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const deliverySchema = z.object({
    sceneToken: z.string().regex(/^[a-f0-9]{64}$/u, '场景令牌格式不合法'),
    wxLoginCode: z.string().trim().min(1).max(128),
    orderNo: z.string().trim().min(1).max(64),
})

export function createCustomerRoutes(
    rpc: Pick<LogisticsRpc, 'customerDelivery'>,
    verifier: SceneCustomerVerifier,
): readonly LogisticsRoute[] {
    const guards = publicGuards()
    return [
        {
            method: 'POST',
            path: LOGISTICS_PATHS.customerDeliveryGet,
            guards,
            handler: async (ctx): Promise<DispatchResult<LogisticsPayload>> =>
                handleRoute(ctx.scope, 'public.deliveries.get', async () => {
                    const result = deliverySchema.safeParse(parseJsonObject(ctx.request.rawBody))
                    if (!result.success) {
                        const field = result.error.issues[0]?.path.join('.') ?? ''
                        throw new LogisticsRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
                    }
                    const input = result.data
                    let customer: Awaited<ReturnType<SceneCustomerVerifier>>
                    try {
                        customer = await verifier({
                            tenantId: requireTenant(ctx.scope),
                            sceneToken: input.sceneToken,
                            wxLoginCode: input.wxLoginCode,
                        })
                    } catch (error) {
                        if (error instanceof SceneCustomerError) {
                            throw new LogisticsRequestError(error.status, error.code, error.message)
                        }
                        throw error
                    }
                    const item = await rpc.customerDelivery(customer.tenantId, customer.customerId, input.orderNo)
                    if (item === null) throw new LogisticsRequestError(404, 'NOT_FOUND', '物流轨迹不存在或订单不属于当前顾客')
                    return okResult(ctx.scope, { item }, 'public.deliveries.get')
                }),
        },
    ]
}
