/**
 * 支付记录路由：列表、详情、统一下单、网关查询与超时关单。
 * 复用约定：金额由服务端重算，统一下单只接受 orderId；微信支付网关调用走 lib/wechat-pay 白名单与签名。
 * 关键约束：凭证缺失或网关失败时明确失败，不自动修改订单状态；管理面读用 payment:read、写用 payment:update。
 */
import crypto from 'node:crypto'
import {
    idOnlySchema,
    parseBody,
    paymentListSchema,
    paymentQuerySchema,
    timeoutCloseSchema,
    unifiedOrderSchema,
} from './fields'
import { handleRoute, PAYMENT_PATHS, readGuards, writeGuards, type PaymentRoute } from './shared'
import type { PaymentRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { PaymentEndpoint } from '../../../modules/payment/payment.contracts'
import { requireWechatPayCredentials } from '../lib/config'
import { okResult, PaymentRequestError, type PaymentPayload } from '../lib/response'
import { buildAuthorization, buildMiniProgramPayParams, httpsGetJson, httpsPostJson } from '../lib/wechat-pay'
import { requireTenant } from '../middleware'

const PAY_API_BASE = 'https://api.mch.weixin.qq.com'

export function createPaymentRoutes(rpc: PaymentRpc): readonly PaymentRoute[] {
    return [
        {
            method: 'POST',
            path: PAYMENT_PATHS.paymentsList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.PAYMENTS_LIST, async () => {
                    const input = parseBody(paymentListSchema, ctx.request)
                    const result = await rpc.paymentList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, result, PaymentEndpoint.PAYMENTS_LIST)
                }),
        },
        {
            method: 'POST',
            path: PAYMENT_PATHS.paymentGet,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.PAYMENT_GET, async () => {
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const item = await rpc.paymentGet(requireTenant(ctx.scope), id)
                    if (item === null) throw new PaymentRequestError(404, 'NOT_FOUND', '支付单不存在')
                    return okResult(ctx.scope, { item }, PaymentEndpoint.PAYMENT_GET)
                }),
        },
        {
            method: 'POST',
            path: PAYMENT_PATHS.unifiedOrder,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.UNIFIED_ORDER, async () => {
                    const input = parseBody(unifiedOrderSchema, ctx.request)
                    if (input.channel === 'ALIPAY') {
                        throw new PaymentRequestError(400, 'CHANNEL_UNAVAILABLE', '支付宝支付通道暂未开通')
                    }
                    const credentials = requireWechatPayCredentials()
                    const result = await rpc.unifiedOrder(requireTenant(ctx.scope), input)
                    if (result.isExisting || result.channel !== 'WECHAT') {
                        return okResult(
                            ctx.scope,
                            {
                                ...result,
                                prepayId: null,
                                codeUrl: null,
                                payParams: null,
                            },
                            PaymentEndpoint.UNIFIED_ORDER,
                        )
                    }
                    const urlPath = '/v3/pay/transactions/jsapi'
                    const body = JSON.stringify({
                        appid: credentials.appId,
                        mchid: credentials.mchId,
                        description: `商城订单 ${result.outTradeNo}`,
                        out_trade_no: result.outTradeNo,
                        notify_url: credentials.notifyUrl,
                        amount: { total: result.amountCents, currency: 'CNY' },
                    })
                    const authorization = buildAuthorization(
                        'POST',
                        urlPath,
                        body,
                        credentials.mchId,
                        credentials.serialNo,
                        credentials.privateKey,
                    )
                    const response = await httpsPostJson(`${PAY_API_BASE}${urlPath}`, body, authorization)
                    const prepayId = typeof response['prepay_id'] === 'string' ? response['prepay_id'] : null
                    if (prepayId === null)
                        throw new PaymentRequestError(502, 'GATEWAY_FAILED', '微信统一下单未返回 prepay_id')
                    const built = buildMiniProgramPayParams(credentials.appId, prepayId, credentials.privateKey)
                    const payParams: Record<string, string> = {
                        appId: built.appId,
                        timeStamp: built.timeStamp,
                        nonceStr: built.nonceStr,
                        package: built.package,
                        signType: built.signType,
                        paySign: built.paySign,
                    }
                    return okResult(
                        ctx.scope,
                        {
                            ...result,
                            prepayId,
                            codeUrl: null,
                            payParams,
                        },
                        PaymentEndpoint.UNIFIED_ORDER,
                    )
                }),
        },
        {
            method: 'POST',
            path: PAYMENT_PATHS.queryOrder,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.QUERY_ORDER, async () => {
                    const { outTradeNo } = parseBody(paymentQuerySchema, ctx.request)
                    const credentials = requireWechatPayCredentials()
                    const urlPath = `/v3/pay/transactions/out-trade-no/${encodeURIComponent(outTradeNo)}?mchid=${encodeURIComponent(credentials.mchId)}`
                    const timestamp = String(Math.floor(Date.now() / 1000))
                    const nonce = crypto.randomBytes(16).toString('hex')
                    const message = `GET\n${urlPath}\n${timestamp}\n${nonce}\n\n`
                    const signature = crypto
                        .createSign('RSA-SHA256')
                        .update(message)
                        .sign(credentials.privateKey, 'base64')
                    const authorization = `WECHATPAY2-SHA256-RSA2048 mchid="${credentials.mchId}",nonce_str="${nonce}",signature="${signature}",timestamp="${timestamp}",serial_no="${credentials.serialNo}"`
                    const remote = await httpsGetJson(`${PAY_API_BASE}${urlPath}`, authorization)
                    const local = await rpc.paymentList(requireTenant(ctx.scope), {
                        keyword: outTradeNo,
                        page: 1,
                        pageSize: 1,
                    })
                    return okResult(
                        ctx.scope,
                        {
                            outTradeNo,
                            gatewayStatus: remote['trade_state'] ?? null,
                            local: local.items.find((item) => item.outTradeNo === outTradeNo) ?? null,
                        },
                        PaymentEndpoint.QUERY_ORDER,
                    )
                }),
        },
        {
            method: 'POST',
            path: PAYMENT_PATHS.timeoutClose,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, PaymentEndpoint.TIMEOUT_CLOSE, async () => {
                    const input = parseBody(timeoutCloseSchema, ctx.request)
                    const data = await rpc.timeoutClose(requireTenant(ctx.scope), input.limit)
                    return okResult(ctx.scope, data, PaymentEndpoint.TIMEOUT_CLOSE)
                }),
        },
    ]
}
