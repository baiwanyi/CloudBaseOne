/**
 * 支付体系云函数入口：承载支付记录、统一下单、退款审批、对账配置与微信支付回调。
 * 复用约定：事件归一、路由匹配、守卫链与响应渲染由 runtime 编排；RPC 与会话源在本函数装配。
 * 关键约束：回调面独立验签且不复用会话守卫；网关可能剥掉 /payment 前缀，进入路由前补回；凭证缺失时资金路径明确失败。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import {
    createRequestId,
    type DispatchResult,
    type HttpResponse,
} from 'cloudfunctionone/runtime/middleware'
import { API_SECURITY_HEADERS, createLazySceneCustomerVerifier, createLogSink, runCompletionLog, withRequestIdHeader } from '@packages/fn'
import { getConfig, getWechatPayCredentialsOrNull } from './lib/config'
import { failResult, notFoundResult, type PaymentPayload } from './lib/response'
import { API_PREFIX, readHttpPath, withPath } from './lib/route-path'
import { createCloudBaseRpc } from './lib/rpc'
import { createPaymentScope, type PaymentScope } from './middleware'
import { buildRoutes } from './routes'
import { paymentNormalizer } from './routes/shared'

const config = getConfig()
const rpc = createCloudBaseRpc(config)
const credentials = getWechatPayCredentialsOrNull()
const routerMain = defineFunction<PaymentScope, PaymentPayload>({
    pathPrefix: API_PREFIX,
    createScope: createPaymentScope,
    createRequestId,
    routes: buildRoutes(rpc, credentials, createLazySceneCustomerVerifier(config)),
    securityHeaders: API_SECURITY_HEADERS,
    resolveResponseHeaders: withRequestIdHeader,
    onMiss: (ctx, miss): DispatchResult<PaymentPayload> =>
        miss.status === 404
            ? notFoundResult(ctx.scope)
            : failResult(ctx.scope, 405, 'METHOD_NOT_ALLOWED', `该路径只接受 ${miss.allowed.join('、')}`),
    normalizeError: paymentNormalizer,
    shouldAwaitCompletion: true,
    onCompleted: async (input): Promise<void> => {
        const scope = input.scope
        await runCompletionLog(
            {
                scope,
                result: input.result,
                method: input.method,
                path: input.path,
                durationMs: performance.now() - scope.startMono,
                action: scope.action,
                uid: scope.uid,
                tenantId: scope.tenantId,
                authMode: scope.authMode,
            },
            createLogSink(getConfig),
        )
    },
})

export async function main(event: unknown): Promise<HttpResponse> {
    return routerMain(withPath(event, readHttpPath(event)))
}
