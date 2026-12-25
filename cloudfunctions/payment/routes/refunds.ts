/**
 * 退款路由：退款申请、双人分离审批与退款记录查询。
 * 复用约定：审批通过后由服务端调用微信支付 APIv3 退款接口；累计金额与月度频次由数据库函数校验。
 * 关键约束：申请人与审批人不得为同一账号；退款单号与回调事件幂等，不重复出款。
 */
import { parseBody, refundApplySchema, refundAuditSchema, refundListSchema } from './fields'
import { handleRoute, PAYMENT_PATHS, readGuards, writeGuards, type PaymentRoute } from './shared'
import type { PaymentRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { PaymentEndpoint } from '../../../modules/payment/payment.contracts'
import { requireWechatPayCredentials } from '../lib/config'
import { okResult, type PaymentPayload } from '../lib/response'
import { buildAuthorization, httpsPostJson } from '../lib/wechat-pay'
import { requireTenant } from '../middleware'

const PAY_API_BASE = 'https://api.mch.weixin.qq.com'

export function createRefundRoutes(rpc: PaymentRpc, store: SessionAuthStore): readonly PaymentRoute[] {
    return [
        {
            method: 'POST',
            path: PAYMENT_PATHS.refundsList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.REFUNDS_LIST, async () => {
                    const input = parseBody(refundListSchema, ctx.request)
                    const result = await rpc.refundList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, result, PaymentEndpoint.REFUNDS_LIST)
                }),
        },
        {
            method: 'POST',
            path: PAYMENT_PATHS.refundApply,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.REFUND_APPLY, async () => {
                    const input = parseBody(refundApplySchema, ctx.request)
                    const data = await rpc.refundApply(requireTenant(ctx.scope), {
                        ...input,
                        applyBy: ctx.scope.uid ?? null,
                    })
                    return okResult(ctx.scope, data, PaymentEndpoint.REFUND_APPLY)
                }),
        },
        {
            method: 'POST',
            path: PAYMENT_PATHS.refundAudit,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.REFUND_AUDIT, async () => {
                    const input = parseBody(refundAuditSchema, ctx.request)
                    const data = await rpc.refundAudit(requireTenant(ctx.scope), {
                        ...input,
                        auditBy: ctx.scope.uid ?? 'unknown',
                    })
                    if (data.status === 'AUDITED') {
                        const credentials = requireWechatPayCredentials()
                        const urlPath = '/v3/refund/domestic/refunds'
                        const body = JSON.stringify({
                            out_trade_no: data.outTradeNo,
                            out_refund_no: data.refundNo,
                            reason: input.remark ?? '退款审批通过',
                            amount: {
                                refund: data.amountCents,
                                total: data.totalAmountCents,
                                currency: 'CNY',
                            },
                        })
                        const authorization = buildAuthorization(
                            'POST',
                            urlPath,
                            body,
                            credentials.mchId,
                            credentials.serialNo,
                            credentials.privateKey,
                        )
                        await httpsPostJson(`${PAY_API_BASE}${urlPath}`, body, authorization)
                    }
                    return okResult(ctx.scope, data, PaymentEndpoint.REFUND_AUDIT)
                }),
        },
    ]
}
