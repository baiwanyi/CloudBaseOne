/**
 * 订单履约云函数入口：单一 Web 函数承载分类、品牌、属性、商品与库存管理接口。
 * 复用约定：事件归一、路由匹配、守卫链与响应渲染由 runtime 编排；RPC 与会话源在本函数装配。
 * 关键约束：网关可能剥掉 /order 前缀，进入路由前补回；未识别异常只回固定文案，不回显数据库错误。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import {
    createRequestId,
    type DispatchResult,
    type HttpResponse,
} from 'cloudfunctionone/runtime/middleware'
import {
    API_SECURITY_HEADERS,
    createCreditClient,
    createLazySceneCustomerVerifier,
    createLogSink,
    runCompletionLog,
    withRequestIdHeader,
} from '@packages/fn'
import { getConfig } from './lib/config'
import { failResult, notFoundResult, type OrderPayload } from './lib/response'
import { API_PREFIX, readHttpPath, withPath } from './lib/route-path'
import { createCloudBaseRpc } from './lib/rpc'
import { createOrderScope, type OrderScope } from './middleware'
import { buildRoutes } from './routes'
import { orderNormalizer } from './routes/shared'

const config = getConfig()
const rpc = createCloudBaseRpc(config)
const creditClient = createCreditClient({
    baseUrl: config.creditServiceUrl,
    internalKey: config.creditInternalKey,
})
const routerMain = defineFunction<OrderScope, OrderPayload>({
    pathPrefix: API_PREFIX,
    createScope: createOrderScope,
    createRequestId,
    routes: buildRoutes(rpc, creditClient, createLazySceneCustomerVerifier(config)),
    securityHeaders: API_SECURITY_HEADERS,
    resolveResponseHeaders: withRequestIdHeader,
    onMiss: (ctx, miss): DispatchResult<OrderPayload> =>
        miss.status === 404
            ? notFoundResult(ctx.scope)
            : failResult(ctx.scope, 405, 'METHOD_NOT_ALLOWED', `该路径只接受 ${miss.allowed.join('、')}`),
    normalizeError: orderNormalizer,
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
