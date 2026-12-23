/**
 * 认证云函数入口：换票、会话探测、登出与失败上报的统一 Web 函数。
 * 复用约定：事件归一、路由匹配、守卫链与响应渲染由 runtime 编排；会话、验签、封禁留在本函数 lib。
 * 关键约束：网关可能剥掉 /auth 前缀，进入路由前补回；Set-Cookie 仅由 handler 通过 scope 意图输出；不回显密钥或内部错误。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import {
    createRequestId,
    DEFAULT_SECURITY_HEADERS,
    type DispatchResult,
    type HttpResponse,
} from 'cloudfunctionone/runtime/middleware'
import { failResponse, type FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { createGatewayTokenVerifier } from './lib/admin-verifier'
import { readConfig } from './lib/config'
import { createDocStore } from './lib/doc-store'
import { authenticateLocalUser } from './lib/local-auth'
import { getPgUserDirectory } from './lib/pg-directory'
import { createRateLimiter } from './lib/rate-limit'
import { normalizeError } from './lib/response'
import { createTicketRevoker, fingerprintOf } from './lib/ticket-revoke'
import { verifyAccessToken } from './lib/verify'
import { createAuthScope, type AuthScope } from './middleware/context'
import { API_PREFIX, readHttpPath, withPath } from './route-path'
import { createAuthRoutes } from './routes'

/** 响应载荷形状：V4 四字段包络 */
type AuthPayload = FunctionResponse<unknown, string>

export async function main(event: unknown): Promise<HttpResponse> {
    const config = readConfig()
    const store = createDocStore(config)
    const uidVerifier = createGatewayTokenVerifier(config.envId)
    const directory = getPgUserDirectory(config)
    const revoker = createTicketRevoker(store)
    const routes = createAuthRoutes({
        config,
        store,
        verifier: (token): Promise<string | null> => verifyAccessToken(
            token,
            uidVerifier,
            Date.now() / 1000,
            async (candidate) => revoker.isRevoked(fingerprintOf(candidate)),
        ),
        profile: (uid) => directory.profile(uid),
        permissions: (uid) => directory.permissions(uid),
        ensureUser: (uid) => directory.ensureUser(uid),
        limiter: createRateLimiter(store),
        revoker,
        refreshEnabled: config.refreshEnabled,
        authenticateLocal: (username, password): Promise<{ uid: string; nickname: string; avatar: string } | null> =>
            authenticateLocalUser(store, username, password).then((user) => user === null ? null : {
                uid: user.uid,
                nickname: user.nickname,
                avatar: user.avatar,
            }),
    })

    const routerMain = defineFunction<AuthScope, AuthPayload>({
        pathPrefix: API_PREFIX,
        createScope: createAuthScope,
        createRequestId,
        routes,
        securityHeaders: DEFAULT_SECURITY_HEADERS,
        corsOrigins: config.corsOrigins,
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
    })

    return routerMain(withPath(event, readHttpPath(event)))
}
