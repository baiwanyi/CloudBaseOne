/**
 * 认证云函数入口：换票、会话探测、登出与失败上报的统一 Web 函数。
 * 复用约定：事件归一、路由匹配、守卫链与响应渲染由 runtime 编排；会话、验签、封禁留在本函数 lib。
 * 关键约束：网关可能剥掉 /auth 前缀，进入路由前补回；Set-Cookie 仅由 handler 通过 scope 意图输出；不回显密钥或内部错误；
 * 依赖在进程内首次请求时构建为单例并缓存（含限流与撤销缓存），配置错误 fail-fast 且统一返回 V4 错误包络。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import {
    createRequestId,
    DEFAULT_SECURITY_HEADERS,
    renderResponse,
    type DispatchResult,
    type HttpResponse,
} from 'cloudfunctionone/runtime/middleware'
import { failResponse, type FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { createLogSink, runCompletionLog } from '@packages/fn'
import { getAdminDirectory } from './lib/admin-directory'
import { createGatewayTokenVerifier } from './lib/admin-verifier'
import { readConfig } from './lib/config'
import { createDocStore } from './lib/doc-store'
import { authenticateLocalUser, createLocalUser } from './lib/local-auth'
import { getPgUserDirectory } from './lib/pg-directory'
import { createRateLimiter } from './lib/rate-limit'
import { AuthRequestError, AuthStorageError, normalizeError } from './lib/response'
import { createTicketRevoker, fingerprintOf } from './lib/ticket-revoke'
import { verifyAccessTokenClaims } from './lib/verify'
import { createAuthScope, type AuthScope } from './middleware/context'
import { API_PREFIX, readHttpPath, withPath } from './route-path'
import { createAuthRoutes } from './routes'
import { createAdminRoutes } from './routes/admin'

/** 响应载荷形状：V4 四字段包络 */
type AuthPayload = FunctionResponse<unknown, string>

/** 缓存后的入口路由函数 */
type AuthRouter = (event: unknown) => Promise<HttpResponse>

let cachedRouter: AuthRouter | null = null

/** 构建入口路由：配置、存储、验签、目录与路由表在此一次性装配 */
function buildRouter(): AuthRouter {
    const config = readConfig()
    const store = createDocStore(config)
    const uidVerifier = createGatewayTokenVerifier(config.envId)
    const directory = getPgUserDirectory(config)
    const revoker = createTicketRevoker(store)
    const limiter = createRateLimiter(store)
    const logSink = createLogSink(() => config)
    const authRoutes = createAuthRoutes({
        config,
        store,
        verifier: async (token: string): Promise<string | null> => {
            const claims = await verifyAccessTokenClaims(token, uidVerifier, Date.now() / 1000, async (candidate) =>
                revoker.isRevoked(fingerprintOf(candidate)),
            )
            if (claims === null) return null
            let passwordChangedAt: number | null
            try {
                passwordChangedAt = await directory.passwordChangedAt(claims.uid)
            } catch (error) {
                const reason = error instanceof Error ? error.message : String(error)
                throw new AuthStorageError(`密码变更时间查询失败: ${reason.slice(0, 120)}`)
            }
            // 改密前签发的 access_token 不可再换票：iat 早于密码变更秒则拒绝
            if (passwordChangedAt !== null && claims.iat < Math.floor(passwordChangedAt / 1000)) return null
            return claims.uid
        },
        profile: (uid) => directory.profile(uid),
        permissions: (uid) => directory.permissions(uid),
        ensureUser: (uid) => directory.ensureUser(uid),
        passwordChangedAt: (uid) => directory.passwordChangedAt(uid),
        markPasswordChanged: (uid) => directory.markPasswordChanged(uid),
        limiter,
        revoker,
        refreshEnabled: config.refreshEnabled,
        registerLocal: async (username: string, password: string): Promise<{ uid: string }> => {
            try {
                const created = await createLocalUser(store, { username, password })
                return { uid: created.uid }
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error)
                if (/已存在|DUPLICATE|ALREADY|PRIMARY KEY/iu.test(message)) {
                    throw new AuthRequestError(409, 'CONFLICT', '用户名已存在')
                }
                throw error
            }
        },
        updateUserRole: (uid, role) => directory.updateUserRole(uid, role),
        authenticateLocal: (username, password): Promise<{ uid: string; nickname: string; avatar: string } | null> =>
            authenticateLocalUser(store, username, password).then((user) =>
                user === null
                    ? null
                    : {
                          uid: user.uid,
                          nickname: user.nickname,
                          avatar: user.avatar,
                      },
            ),
    })
    const routes = [
        ...authRoutes,
        ...createAdminRoutes({
            config,
            store,
            permissions: (uid) => directory.permissions(uid),
            limiter,
            adminDirectory: getAdminDirectory(config),
        }),
    ]

    const routerMain = defineFunction<AuthScope, AuthPayload>({
        pathPrefix: API_PREFIX,
        createScope: createAuthScope,
        createRequestId,
        routes,
        securityHeaders: DEFAULT_SECURITY_HEADERS,
        resolveResponseHeaders: (_result, scope): Readonly<Record<string, readonly string[]>> => {
            const cookies: string[] = []
            if (scope.cookie !== null) cookies.push(scope.cookie.value)
            if (scope.refreshCookie !== null) cookies.push(scope.refreshCookie.value)
            return cookies.length > 0 ? { 'Set-Cookie': cookies } : {}
        },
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
        console.info(`[Auth] ${requestId} 入口异常 ${reason.slice(0, 200)}`)
        return renderResponse(
            500,
            failResponse(requestId, 'INTERNAL_ERROR', '请求处理失败'),
            {},
            DEFAULT_SECURITY_HEADERS,
        )
    }
}
