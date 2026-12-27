/**
 * 支付域顾客态路由：校验 scene_token 与订单归属后返回微信 JSAPI 小程序调起支付参数。
 * 复用约定：复用 unifiedOrder 幂等下单、lib/wechat-pay 签名与 publicGuards，密钥仅存服务端。
 * 关键约束：按 (tenant_id, customer_id) 校验订单归属；支付凭据未就绪返回明确 503，不接真实资金、不自动改订单状态。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { SceneCustomerError, type SceneCustomerVerifier } from '@packages/fn'
import { handleRoute, PAYMENT_PATHS, publicGuards, type PaymentRoute } from './shared'
import type { WechatPayCredentials } from '../lib/config'
import type { PaymentRpc } from '../lib/rpc'
import { okResult, PaymentRequestError, type PaymentPayload } from '../lib/response'
import { buildAuthorization, buildMiniProgramPayParams, httpsPostJson } from '../lib/wechat-pay'
import { requireTenant } from '../middleware'

const PAY_API_BASE = 'https://api.mch.weixin.qq.com'
const prepaySchema = z.object({
    sceneToken: z.string().regex(/^[a-f0-9]{64}$/u, '场景令牌格式不合法'),
    wxLoginCode: z.string().trim().min(1).max(128),
    orderNo: z.string().trim().min(1).max(64),
})

export function createCustomerRoutes(
    rpc: Pick<PaymentRpc, 'customerOrderId' | 'unifiedOrder'>,
    credentials: WechatPayCredentials | null,
    verifier: SceneCustomerVerifier,
): readonly PaymentRoute[] {
    const guards = publicGuards()
    return [
        {
            method: 'POST',
            path: PAYMENT_PATHS.customerPrepay,
            guards,
            handler: async (ctx): Promise<DispatchResult<PaymentPayload>> =>
                handleRoute(ctx.scope, 'public.mall.prepay', async () => {
                    const result = prepaySchema.safeParse(parseJsonObject(ctx.request.rawBody))
                    if (!result.success) {
                        const field = result.error.issues[0]?.path.join('.') ?? ''
                        throw new PaymentRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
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
                            throw new PaymentRequestError(error.status, error.code, error.message)
                        }
                        throw error
                    }
                    const orderId = await rpc.customerOrderId(customer.tenantId, customer.customerId, input.orderNo)
                    if (orderId === null) throw new PaymentRequestError(404, 'ORDER_NOT_FOUND', '订单不存在或不属于当前顾客')
                    if (credentials === null) {
                        throw new PaymentRequestError(503, 'WECHAT_PAY_CREDENTIALS_MISSING', '微信支付凭据未配置')
                    }
                    const unified = await rpc.unifiedOrder(customer.tenantId, {
                        orderId,
                        channel: 'WECHAT',
                    })
                    if (unified.isExisting || unified.channel !== 'WECHAT') {
                        return okResult(ctx.scope, {
                            outTradeNo: unified.outTradeNo,
                            amountCents: unified.amountCents,
                            payParams: null,
                        }, 'public.mall.prepay')
                    }
                    const urlPath = '/v3/pay/transactions/jsapi'
                    const body = JSON.stringify({
                        appid: credentials.appId,
                        mchid: credentials.mchId,
                        description: `商城订单 ${unified.outTradeNo}`,
                        out_trade_no: unified.outTradeNo,
                        notify_url: credentials.notifyUrl,
                        amount: { total: unified.amountCents, currency: 'CNY' },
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
                    if (prepayId === null) throw new PaymentRequestError(502, 'GATEWAY_FAILED', '微信统一下单未返回 prepay_id')
                    const built = buildMiniProgramPayParams(credentials.appId, prepayId, credentials.privateKey)
                    return okResult(ctx.scope, {
                        outTradeNo: unified.outTradeNo,
                        amountCents: unified.amountCents,
                        prepayId,
                        payParams: {
                            appId: built.appId,
                            timeStamp: built.timeStamp,
                            nonceStr: built.nonceStr,
                            package: built.package,
                            signType: built.signType,
                            paySign: built.paySign,
                        },
                    }, 'public.mall.prepay')
                }),
        },
    ]
}
