/**
 * 支付域公开只读路由：按商户单号返回脱敏支付状态供小程序展示。
 * 复用约定：免会话，仅 publicGuards 限流与租户解析；交易号、回调摘要与配置不下发。
 * 关键约束：不提供公开统一下单或退款接口，资金写操作须经会话鉴权与网关验签。
 */
import { z } from 'zod'
import { parseBody } from './fields'
import { handleRoute, PAYMENT_PATHS, publicGuards, type PaymentRoute } from './shared'
import type { PaymentRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { PaymentPublicEndpoint } from '../../../modules/payment/payment.contracts'
import { okResult, PaymentRequestError, type PaymentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const outTradeNoSchema = z.object({ outTradeNo: z.string().trim().min(1).max(64) })

export function createPublicRoutes(rpc: PaymentRpc): readonly PaymentRoute[] {
    return [
        {
            method: 'POST',
            path: PAYMENT_PATHS.publicStatus,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentPublicEndpoint.STATUS, async () => {
                    const input = parseBody(outTradeNoSchema, ctx.request)
                    const item = await rpc.publicStatus(requireTenant(ctx.scope), input.outTradeNo)
                    if (item === null) throw new PaymentRequestError(404, 'NOT_FOUND', '支付单不存在')
                    return okResult(ctx.scope, { item }, PaymentPublicEndpoint.STATUS)
                }),
        },
    ]
}
