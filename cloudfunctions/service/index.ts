/**
 * 服务云函数入口：单一 Web 函数承载默认文件域、商城域与小程序域接口。
 * 复用约定：事件归一、路由匹配、守卫链与响应渲染由 runtime 编排；域路由由 routes/domains 按域装配，本文件只做运行时装配。
 * 关键约束：网关可能剥掉 /service 前缀，进入路由前补回；路由顺序与 HTTP 路径保持不变，未识别异常只回固定文案。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import {
    createRequestId,
    type DispatchResult,
    type HttpResponse,
} from 'cloudfunctionone/runtime/middleware'
import { API_SECURITY_HEADERS, createLogSink, runCompletionLog, withRequestIdHeader } from '@packages/fn'
import { getConfig } from './lib/config'
import { failResult, notFoundResult, type ServicePayload } from './lib/response'
import { API_PREFIX, readHttpPath, withPath } from './lib/route-path'
import { createServiceScope, type ServiceScope } from './middleware'
import { createServiceDomainRoutes } from './routes/domains'
import { serviceNormalizer } from './routes/shared'

const config = getConfig()
const domains = createServiceDomainRoutes(config)
const routerMain = defineFunction<ServiceScope, ServicePayload>({
    pathPrefix: API_PREFIX,
    createScope: createServiceScope,
    createRequestId,
    routes: [...domains.file, ...domains.mall, ...domains.miniprogram],
    securityHeaders: API_SECURITY_HEADERS,
    resolveResponseHeaders: withRequestIdHeader,
    onMiss: (ctx, miss): DispatchResult<ServicePayload> =>
        miss.status === 404
            ? notFoundResult(ctx.scope)
            : failResult(ctx.scope, 405, 'METHOD_NOT_ALLOWED', `该路径只接受 ${miss.allowed.join('、')}`),
    normalizeError: serviceNormalizer,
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
