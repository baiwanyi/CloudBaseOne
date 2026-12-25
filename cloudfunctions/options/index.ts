/**
 * 系统配置云函数入口：单一 Web 函数承载管理面、公开面与内部面三类流量。
 * 复用约定：事件归一、路由匹配、守卫链与响应渲染由 runtime 编排；存储、缓存、加解密与审计留在本函数 lib。
 * 关键约束：网关可能剥掉 /options 前缀，进入路由前补回；审计在响应前完成，失败只降级不阻断；
 * 不回显密钥、环境 ID 或数据库内部错误细节。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import {
    createRequestId,
    DEFAULT_SECURITY_HEADERS,
    type DispatchResult,
    type HttpResponse,
} from 'cloudfunctionone/runtime/middleware'
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import { notFoundResult, normalizeRouteError, failResult, type OptionPayload } from './lib/response'
import { API_PREFIX, readHttpPath, withPath } from './lib/route-path'
import { runCompletion } from './lib/telemetry.service'
import { createOptionsScope, type OptionsScope } from './middleware'
import { routes } from './routes'

const normalizeError = createEnvelopeNormalizer<OptionPayload, OptionsScope>({
    mapError: (error, scope): NormalizedFailure<OptionPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<OptionPayload> => normalizeRouteError(error, scope),
})

const routerMain = defineFunction<OptionsScope, OptionPayload>({
    pathPrefix: API_PREFIX,
    createScope: createOptionsScope,
    createRequestId,
    routes,
    securityHeaders: DEFAULT_SECURITY_HEADERS,
    onMiss: (ctx, miss): DispatchResult<OptionPayload> =>
        miss.status === 404
            ? notFoundResult(ctx.scope)
            : failResult(ctx.scope, 405, 'METHOD_NOT_ALLOWED', `该路径只接受 ${miss.allowed.join('、')}`),
    normalizeError,
    // 限流等可重试错误回填重试秒数，经 Retry-After 头送达消费端
    resolveResponseHeaders: (_result, scope): Readonly<Record<string, string>> | undefined =>
        scope.retryAfterSeconds === null ? undefined : { 'Retry-After': String(scope.retryAfterSeconds) },
    shouldAwaitCompletion: true,
    onCompleted: async (input): Promise<void> => {
        const scope = input.scope
        await runCompletion(
            {
                scope,
                result: input.result,
                method: input.method,
                path: input.path,
                durationMs: performance.now() - scope.startMono,
                action: scope.action,
                uid: scope.sessionUid,
                tenantId: scope.tenantId,
                authMode: scope.authMode,
            },
            scope.auditKey,
        )
    },
})

export async function main(event: unknown): Promise<HttpResponse> {
    return routerMain(withPath(event, readHttpPath(event)))
}
