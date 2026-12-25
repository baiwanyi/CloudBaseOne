/**
 * 支付回调路由：微信支付 APIv3 通知验签、AES-GCM 解密、幂等落账与快速应答。
 * 复用约定：回调面使用独立验签守卫，不走会话与 JSON 守卫；正常返回 200 SUCCESS，处理失败返回 500 FAIL 让支付方重试。
 * 关键约束：不信任回调金额，数据库函数重算比对（误差 ≤1 分）；回调摘要以 SHA-256 留痕并脱敏。
 */
import crypto from 'node:crypto'
import { z } from 'zod'
import { callbackGuards, handleRoute, PAYMENT_PATHS, type PaymentRoute } from './shared'
import type { WechatPayCredentials } from '../lib/config'
import type { PaymentRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { PaymentEndpoint, type PaymentCallbackResult } from '../../../modules/payment/payment.contracts'
import { PaymentRequestError, type PaymentPayload } from '../lib/response'
import { decryptResource } from '../lib/wechat-pay'
import { requireTenant } from '../middleware'

const notifySchema = z.object({
    id: z.string().min(1),
    event_type: z.string().min(1),
    resource: z.object({
        ciphertext: z.string().min(1),
        nonce: z.string().min(1),
        associated_data: z.string().default(''),
    }),
})

function callbackResult(requestId: string, ok: boolean, message: string): DispatchResult<PaymentPayload> {
    const payload: PaymentCallbackResult = { code: ok ? 'SUCCESS' : 'FAIL', message }
    return { status: ok ? 200 : 500, payload: { requestId, ...payload } }
}

export function createCallbackRoutes(
    rpc: PaymentRpc,
    credentials: WechatPayCredentials | null,
): readonly PaymentRoute[] {
    const guards =
        credentials === null
            ? [
                  (): void => {
                      throw new PaymentRequestError(503, 'PAY_CONFIG_MISSING', '支付回调验签凭证未就绪')
                  },
              ]
            : callbackGuards(credentials)

    return [
        {
            method: 'POST',
            path: PAYMENT_PATHS.payCallback,
            guards,
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.PAY_CALLBACK, async () => {
                    let parsed: z.infer<typeof notifySchema>
                    try {
                        parsed = notifySchema.parse(JSON.parse(ctx.request.rawBody))
                    } catch {
                        return callbackResult(ctx.request.requestId, false, '回调格式不合法')
                    }
                    if (credentials === null) {
                        return callbackResult(ctx.request.requestId, false, '支付凭证未就绪')
                    }
                    try {
                        const resource = decryptResource(
                            parsed.resource.ciphertext,
                            parsed.resource.nonce,
                            parsed.resource.associated_data,
                            credentials.apiV3Key,
                        )
                        const result = await rpc.callbackApply(requireTenant(ctx.scope), {
                            outTradeNo: resource.out_trade_no ?? '',
                            transactionId: resource.transaction_id ?? '',
                            amountCents: resource.amount?.total ?? 0,
                            eventId: parsed.id,
                            eventType: parsed.event_type,
                            rawHash: crypto.createHash('sha256').update(ctx.request.rawBody).digest('hex'),
                        })
                        return callbackResult(
                            ctx.request.requestId,
                            result.isIdempotent || result.status === 'PAID',
                            '成功',
                        )
                    } catch (error) {
                        const message = error instanceof Error ? error.message : '回调处理失败'
                        return callbackResult(ctx.request.requestId, false, message.slice(0, 100))
                    }
                }),
        },
        {
            method: 'POST',
            path: PAYMENT_PATHS.refundCallback,
            guards,
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.REFUND_CALLBACK, async () => {
                    let parsed: z.infer<typeof notifySchema>
                    try {
                        parsed = notifySchema.parse(JSON.parse(ctx.request.rawBody))
                    } catch {
                        return callbackResult(ctx.request.requestId, false, '回调格式不合法')
                    }
                    if (credentials === null) {
                        return callbackResult(ctx.request.requestId, false, '支付凭证未就绪')
                    }
                    try {
                        const resource = decryptResource(
                            parsed.resource.ciphertext,
                            parsed.resource.nonce,
                            parsed.resource.associated_data,
                            credentials.apiV3Key,
                        )
                        await rpc.refundCallbackApply(requireTenant(ctx.scope), {
                            refundNo: resource.out_refund_no ?? '',
                            eventId: parsed.id,
                            eventType: parsed.event_type,
                            rawHash: crypto.createHash('sha256').update(ctx.request.rawBody).digest('hex'),
                        })
                        return callbackResult(ctx.request.requestId, true, '成功')
                    } catch (error) {
                        const message = error instanceof Error ? error.message : '退款回调处理失败'
                        return callbackResult(ctx.request.requestId, false, message.slice(0, 100))
                    }
                }),
        },
    ]
}
