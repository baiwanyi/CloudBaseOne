/**
 * 认证云函数入口：Bearer 会话探测、登录上报与租户用户/角色/登录日志管理 Web 函数。
 * 复用约定：事件归一、路由匹配与响应渲染由 runtime 编排；身份解析与租户 RPC 经 @packages/fn 装配。
 * 关键约束：网关可能剥掉 /auth 前缀，进入路由前补回；
 * 全部端点经来源白名单与基础限流；配置与路由进程内单例缓存，初始化异常统一返回 V4 错误包络且不回显内部细节。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import { createRequestId, renderResponse, runGuards, type DispatchResult, type HttpResponse } from 'cloudfunctionone/runtime/middleware'
import { failResponse, type FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import {
    API_SECURITY_HEADERS,
    createLogSink,
    createTenantIdentityResolver,
    createTenantRpcCaller,
    runCompletionLog,
    withRequestIdHeader,
} from '@packages/fn'
import { readConfig } from './lib/config'
import { normalizeError } from './lib/response'
import { createAuthScope, type AuthScope } from './middleware/context'
import { createAuthGuards } from './middleware/guards'
import { API_PREFIX, readHttpPath, withPath } from './route-path'
import { createApiKeyRoutes } from './routes/api-keys'
import { createDashboardRoutes } from './routes/dashboard'
import { createPublicRoutes } from './routes/public'
import { createTenantRoutes } from './routes/tenant'

/** 响应载荷形状：V4 四字段包络 */
type AuthPayload = FunctionResponse<unknown, string>

/** 缓存后的入口路由函数 */
type AuthRouter = (event: unknown) => Promise<HttpResponse>

let cachedRouter: AuthRouter | null = null

/** 构建入口路由：配置、身份解析、租户 RPC 与路由表一次性装配 */
function buildRouter(): AuthRouter {
    const config = readConfig()
    const logSink = createLogSink(() => config)
    const deps = {
        resolveIdentity: createTenantIdentityResolver(config),
        callRpc: createTenantRpcCaller(config),
    }
    const routes = [
        ...createTenantRoutes(deps),
        ...createDashboardRoutes(deps),
        ...createPublicRoutes(deps),
        ...createApiKeyRoutes(deps, config.apiKey),
    ]
    const authGuards = createAuthGuards(config)

    const routerMain = defineFunction<AuthScope, AuthPayload>({
        pathPrefix: API_PREFIX,
        createScope: createAuthScope,
        createRequestId,
        routes,
        middlewares: [
            async (ctx, next): Promise<void> => {
                await runGuards(authGuards, ctx.request, ctx.scope)
                await next()
            },
        ],
        securityHeaders: API_SECURITY_HEADERS,
        resolveResponseHeaders: withRequestIdHeader,
        onMiss: (ctx, miss): DispatchResult<AuthPayload> => ({
            status: miss.status === 404 ? 404 : 405,
            payload: failResponse(
                ctx.scope.requestId,
                miss.status === 404 ? 'NOT_FOUND' : 'METHOD_NOT_ALLOWED',
                miss.status === 404 ? '接口不存在' : '方法不允许',
            ),
        }),
        normalizeError: (error, scope): DispatchResult<AuthPayload> => normalizeError(scope.requestId, error),
        shouldAwaitCompletion: true,
        onCompleted: async (input): Promise<void> => {
            await runCompletionLog(
                {
                    scope: input.scope,
                    result: input.result,
                    method: input.method,
                    path: input.path,
                    durationMs: Date.now() - input.scope.startedAt,
                    action: null,
                    uid: input.scope.uid,
                    tenantId: null,
                    authMode: null,
                },
                logSink,
            )
        },
    })

    return (event: unknown): Promise<HttpResponse> => routerMain(withPath(event, readHttpPath(event)))
}

/** 惰性获取入口路由；初始化异常由 main 统一兜底为 V4 错误包络 */
function getRouter(): AuthRouter {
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
        console.info('[Auth] ' + requestId + ' 入口异常 ' + reason.slice(0, 200))
        return renderResponse(
            500,
            failResponse(requestId, 'INTERNAL_ERROR', '请求处理失败'),
            {},
            API_SECURITY_HEADERS,
        )
    }
}
