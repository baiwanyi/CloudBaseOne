/**
 * 服务云函数入口：文件管理七端点 Web 函数。
 * 复用约定：事件归一、路由匹配与响应渲染由 runtime 编排；身份解析、文件 RPC 与云存储按进程内单例装配。
 * 关键约束：网关可能剥掉 /service 前缀，进入路由前补回；配置与路由惰性缓存，异常只回固定文案。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import { createRequestId, renderResponse, type DispatchResult, type HttpResponse } from 'cloudfunctionone/runtime/middleware'
import { failResponse, type FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { API_SECURITY_HEADERS, createLogSink, runCompletionLog, withRequestIdHeader } from '@packages/fn'
import { getConfig } from './lib/config'
import { normalizeRouteError } from './lib/response'
import { API_PREFIX, readHttpPath, withPath } from './lib/route-path'
import { createCloudBaseRpc } from './lib/rpc'
import { createCloudBaseStorage } from './lib/storage'
import { createServiceScope, type ServiceScope } from './middleware'
import { createFileRoutes } from './routes/file'

/** 响应载荷形状：V4 四字段包络 */
type ServiceFunctionPayload = FunctionResponse<unknown, string>

/** 缓存后的入口路由函数 */
type ServiceRouter = (event: unknown) => Promise<HttpResponse>

let cachedRouter: ServiceRouter | null = null

/** 构建入口路由：配置、文件 RPC、云存储与路由表一次性装配 */
function buildRouter(): ServiceRouter {
    const config = getConfig()
    const logSink = createLogSink(() => config)
    const rpc = createCloudBaseRpc(config)
    const storage = createCloudBaseStorage(config)
    const routes = createFileRoutes(rpc, {
        storage,
        mediaCdnDomain: config.mediaCdnDomain,
        storageBucket: config.storageBucket,
    })

    const routerMain = defineFunction<ServiceScope, ServiceFunctionPayload>({
        pathPrefix: API_PREFIX,
        createScope: createServiceScope,
        createRequestId,
        routes,
        securityHeaders: API_SECURITY_HEADERS,
        resolveResponseHeaders: withRequestIdHeader,
        onMiss: (ctx, miss): DispatchResult<ServiceFunctionPayload> => ({
            status: miss.status === 404 ? 404 : 405,
            payload: failResponse(
                ctx.scope.requestId,
                miss.status === 404 ? 'NOT_FOUND' : 'METHOD_NOT_ALLOWED',
                miss.status === 404 ? '接口不存在' : '方法不允许',
            ),
        }),
        normalizeError: (error, scope): DispatchResult<ServiceFunctionPayload> => normalizeRouteError(error, scope),
        shouldAwaitCompletion: true,
        onCompleted: async (input): Promise<void> => {
            await runCompletionLog(
                {
                    scope: input.scope,
                    result: input.result,
                    method: input.method,
                    path: input.path,
                    durationMs: Date.now() - input.scope.startedAt,
                    action: input.scope.action,
                    uid: input.scope.uid,
                    tenantId: input.scope.tenantId,
                    authMode: input.scope.authMode,
                },
                logSink,
            )
        },
    })

    return (event: unknown): Promise<HttpResponse> => routerMain(withPath(event, readHttpPath(event)))
}

/** 惰性获取入口路由；初始化异常由 main 统一兜底为 V4 错误包络 */
function getRouter(): ServiceRouter {
    if (cachedRouter === null) cachedRouter = buildRouter()
    return cachedRouter
}

export async function main(event: unknown): Promise<HttpResponse> {
    try {
        const router = getRouter()
        return await router(event)
    } catch (error) {
        const requestId = createRequestId()
        const reason = error instanceof Error ? error.message : String(error)
        console.info('[service] ' + requestId + ' 入口异常 ' + reason.slice(0, 200))
        return renderResponse(
            500,
            failResponse(requestId, 'INTERNAL_ERROR', '请求处理失败'),
            {},
            API_SECURITY_HEADERS,
        )
    }
}
