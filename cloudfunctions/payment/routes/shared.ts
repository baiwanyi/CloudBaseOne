/**
 * 路由公共构造：支付体系管理面与回调面的守卫组合与业务包装。
 * 复用约定：管理端点走会话 + PaymentPermission 守卫；回调端点独立验签守卫，不复用管理面 JSON 守卫。
 * 关键约束：回调验签失败返回 401 且不推进订单；所有端点按固定单租户回填 tenantId。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import type { WechatPayCredentials } from '../lib/config'
import type { SessionAuthStore } from '../lib/session-auth'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { PaymentPermission } from '../../../modules/payment/payment.contracts'
import { normalizeRouteError, PaymentRequestError, type PaymentPayload } from '../lib/response'
import { verifyNotifySignature } from '../lib/wechat-pay'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type PaymentScope,
} from '../middleware'

export type PaymentRoute = RouteDefinition<PaymentScope, PaymentPayload>

/** 读取类守卫组合 */
/** 公开只读守卫：限流与固定单租户，不校验会话与权限码；数据过滤由公开 RPC 强制 */
export function publicGuards(): readonly HttpGuard<PaymentScope>[] {
    return [createRateGuard('public'), createTenantGuard()]
}

export function readGuards(store: SessionAuthStore): readonly HttpGuard<PaymentScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createSessionGuard(PaymentPermission.READ, store),
        createTenantGuard(),
    ]
}

/** 写入类守卫组合 */
export function writeGuards(store: SessionAuthStore): readonly HttpGuard<PaymentScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('write'),
        createSessionGuard(PaymentPermission.UPDATE, store),
        createTenantGuard(),
    ]
}

/** 支付回调独立守卫：四头验签 + 5 分钟防重放，不校验会话与 JSON 内容类型 */
export function callbackGuards(credentials: WechatPayCredentials): readonly HttpGuard<PaymentScope>[] {
    return [
        createRateGuard('write'),
        (request): void => {
            const headers: Record<string, string> = {}
            Object.entries(request.headers).forEach(([key, value]) => {
                headers[key.toLowerCase()] = value
            })
            if (!verifyNotifySignature(request.rawBody, headers, credentials.publicKey)) {
                throw new PaymentRequestError(401, 'SIGNATURE_INVALID', '支付回调验签失败')
            }
        },
        createTenantGuard(),
    ]
}

export function handleRoute(
    scope: PaymentScope,
    action: string,
    run: () => Promise<DispatchResult<PaymentPayload>>,
): Promise<DispatchResult<PaymentPayload>> {
    scope.action = action
    return run()
}

export const paymentNormalizer = createEnvelopeNormalizer<PaymentPayload, PaymentScope>({
    mapError: (error, scope): NormalizedFailure<PaymentPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<PaymentPayload> => normalizeRouteError(error, scope),
})

/** 函数内路由路径：与 pathPrefix=/payment 拼接后对应契约端点 */
export const PAYMENT_PATHS = {
    paymentsList: '/payments/list',
    paymentGet: '/payments/get',
    unifiedOrder: '/payments/unified-order',
    queryOrder: '/payments/query',
    refundsList: '/refunds/list',
    refundApply: '/refunds/apply',
    refundAudit: '/refunds/audit',
    reconciliationList: '/reconciliation/list',
    configGet: '/config/get',
    configUpdate: '/config/update',
    timeoutClose: '/internal/timeout-close',
    payCallback: '/callbacks/pay',
    refundCallback: '/callbacks/refund',
    publicStatus: '/public/status',
} as const
