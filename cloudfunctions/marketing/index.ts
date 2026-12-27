/**
 * 营销活动云函数入口：单一 Web 函数承载活动管理端点与内部优惠叠加重算端点。
 * 复用约定：事件归一、路由匹配、守卫链与响应渲染由 runtime 编排；RPC 与会话源在本函数装配。
 * 关键约束：网关可能剥掉 /marketing 前缀，进入路由前补回；未识别异常只回固定文案，不回显数据库错误。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import {
    createRequestId,
    type DispatchResult,
    type HttpResponse,
} from 'cloudfunctionone/runtime/middleware'
import { API_SECURITY_HEADERS, createLazySceneCustomerVerifier, createLogSink, runCompletionLog, withRequestIdHeader } from '@packages/fn'
import { getConfig } from './lib/config'
import { failResult, notFoundResult, type MarketingPayload } from './lib/response'
import { API_PREFIX, readHttpPath, withPath } from './lib/route-path'
import { createCloudBaseRpc } from './lib/rpc'
import { createMarketingScope, type MarketingScope } from './middleware'
import { buildRoutes } from './routes'
import { marketingNormalizer } from './routes/shared'

const config = getConfig()
const rpc = createCloudBaseRpc(config)
const routerMain = defineFunction<MarketingScope, MarketingPayload>({
    pathPrefix: API_PREFIX,
    createScope: createMarketingScope,
    createRequestId,
    routes: buildRoutes(rpc, createLazySceneCustomerVerifier(config)),
    securityHeaders: API_SECURITY_HEADERS,
    resolveResponseHeaders: withRequestIdHeader,
    onMiss: (ctx, miss): DispatchResult<MarketingPayload> =>
        miss.status === 404
            ? notFoundResult(ctx.scope)
            : failResult(ctx.scope, 405, 'METHOD_NOT_ALLOWED', `该路径只接受 ${miss.allowed.join('、')}`),
    normalizeError: marketingNormalizer,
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
