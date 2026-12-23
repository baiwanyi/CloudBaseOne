/**
 * 认证路由处理器：换票、会话探测、登出与失败上报的业务编排。
 * 复用约定：依赖经工厂注入（配置/store/验签器/资料查询/权限查询），handler 只编排不接触 SDK 与数据库细节。
 * 关键约束：换票仅当验签 uid 与请求 uid 一致才建会话；会话解析经平台按 uid 复核；写回 Cookie 由 scope 传递。
 */
import { extractBearerToken, parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import {
    type AuthUser,
    type LoginFailureResult,
    type LoginResult,
    type RefreshResult,
    type SessionState,
} from '@packages/contracts'
import { clearUserBlocks, isBlocked, recordFailure } from './lib/lockout'
import { consumeRefreshToken, issueRefreshToken, revokeRefreshTokensByUid } from './lib/refresh'
import { failResult, okResult } from './lib/response'
import {
    buildRefreshCookie,
    buildSessionCookie,
    createSession,
    issueCsrfToken,
    readRefreshCookie,
    readSessionCookie,
    resolveAndRenew,
    verifyCsrfToken,
} from './lib/session'
import { fingerprintOf, type TicketRevoker } from './lib/ticket-revoke'
import type { AuthFunctionConfig } from './lib/config'
import type { RateLimiter } from './lib/rate-limit'
import type { AuthStore } from './lib/store'
import type { AuthScope } from './middleware/context'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest, DispatchResult } from 'cloudfunctionone/runtime/middleware'
import type { FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'

/** 资料查询结果：由调用方注入，返回前端可见白名单字段与角色 */
export interface ProfileLookup {
    (uid: string): Promise<{ nickname: string; avatar: string; role: string }>
}

/** 权限查询结果：由调用方注入 */
export interface PermissionLookup {
    (uid: string): Promise<string[]>
}

/** 路由依赖 */
export interface AuthDependencies {
    readonly config: AuthFunctionConfig
    readonly store: AuthStore
    readonly verifier: (token: string) => Promise<string | null>
    readonly profile: ProfileLookup
    readonly permissions: PermissionLookup
    /** 登录成功时幂等建号/同步资料，失败由实现方降级不阻断登录 */
    readonly ensureUser: (uid: string) => Promise<void>
    readonly limiter: RateLimiter
    readonly revoker: TicketRevoker
    /** 本地身份校验：返回用户 uid 与展示资料，失败返回 null */
    readonly authenticateLocal: (username: string, password: string) => Promise<{
        uid: string
        nickname: string
        avatar: string
    } | null>
    /** 是否签发移动端刷新令牌，由配置开关控制 */
    readonly refreshEnabled: boolean
}

/** 统一响应载荷形状：V4 四字段包络 */
type AuthPayload = FunctionResponse<unknown, string>

/** 读取字符串字段；缺失或空串返回 null */
function readString(body: Record<string, unknown>, key: string): string | null {
    const value = body[key]
    return typeof value === 'string' && value.length > 0 ? value : null
}

/** 规范化客户端 IP 计数键：缺失时用占位符 */
function clientKey(request: CloudFunctionRequest): string {
    return request.clientIp ?? 'unknown'
}

/** 构造路由表：所有 handler 共享注入依赖 */
export function createAuthRoutes(deps: AuthDependencies): readonly RouteDefinition<AuthScope, AuthPayload>[] {
    const { config, store, verifier, profile, permissions, ensureUser, limiter, revoker, authenticateLocal } = deps
    const isRefreshEnabled = deps.refreshEnabled

    /** 限流判定：超限时返回 429 并带重试秒数 */
    async function enforceLimit(
        ctx: { scope: AuthScope; request: CloudFunctionRequest },
        bucket: string,
        key: string,
        limit: number,
    ): Promise<DispatchResult<AuthPayload> | null> {
        const decision = await limiter.check(
            `auth:${bucket}:${key}`,
            limit,
            config.rateLimitWindowSeconds * 1000,
            ctx.request.startedAt,
        )
        if (decision.allowed) return null
        if (decision.storageError === true) {
            return failResult(ctx.scope.requestId, 'SERVICE_UNAVAILABLE', '认证服务暂时不可用，请稍后重试', 503)
        }
        return failResult(ctx.scope.requestId, 'RATE_LIMITED', `请求过于频繁，请 ${decision.retryAfterSeconds} 秒后重试`, 429)
    }

    /** 装配前端可见用户资料 */
    async function assembleUser(uid: string): Promise<AuthUser> {
        const [info, keys] = await Promise.all([profile(uid), permissions(uid)])
        return {
            uid,
            nickname: info.nickname,
            avatar: info.avatar,
            role: info.role,
            permissions: keys,
        }
    }

    /** POST /auth/cloudbase/login：验签换票 */
    const cloudbaseLogin: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/cloudbase/login',
        handler: async (ctx) => {
            const limited = await enforceLimit(ctx, 'login', clientKey(ctx.request), config.loginRateLimit)
            if (limited !== null) return limited
            const body = parseJsonObject(ctx.request.rawBody)
            const inputUid = readString(body, 'uid') ?? ''
            const provider = readString(body, 'provider') ?? ''
            const bearer = extractBearerToken(ctx.request.headers['authorization'])
            if (bearer === null || inputUid.length === 0) {
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '缺少有效凭证', 401)
            }
            const verifiedUid = await verifier(bearer)
            if (verifiedUid === null || verifiedUid !== inputUid) {
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '身份校验失败', 401)
            }
            const now = Date.now()
            if (await isBlocked(store, 'ip', clientKey(ctx.request), now)) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '请求过于频繁，请稍后重试', 403)
            }
            if (await isBlocked(store, 'username', verifiedUid, now)) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '该账号已被临时封禁', 403)
            }
            await clearUserBlocks(store, verifiedUid)
            await ensureUser(verifiedUid)
            const doc = await createSession(store, config, verifiedUid, provider, now)
            ctx.scope.sid = doc.sid
            ctx.scope.uid = verifiedUid
            ctx.scope.cookie = { value: buildSessionCookie(doc.sid, config.sessionTtlSeconds, isCrossSite(ctx.request)) }
            const user = await assembleUser(verifiedUid)
            if (isRefreshEnabled) {
                const issued = await issueRefreshToken(store, verifiedUid, doc.sid, now, config.refreshTtlSeconds)
                ctx.scope.refreshCookie = {
                    value: buildRefreshCookie(issued.token, config.refreshTtlSeconds, isCrossSite(ctx.request)),
                }
            }
            const result: LoginResult = {
                sessionId: doc.sid,
                csrfToken: issueCsrfToken(config, doc.sid),
                user,
                registrationStatus: 'registered',
            }
            return okResult(ctx.scope.requestId, result)
        },
    }

    /** POST /auth/local/login：本地用户名密码登录，建会话流程与换票同构 */
    const localLogin: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/local/login',
        handler: async (ctx) => {
            const limited = await enforceLimit(ctx, 'local-login', clientKey(ctx.request), config.loginRateLimit)
            if (limited !== null) return limited
            const body = parseJsonObject(ctx.request.rawBody)
            const username = readString(body, 'username') ?? ''
            const password = readString(body, 'password') ?? ''
            if (username.length === 0 || password.length === 0) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '缺少用户名或密码')
            }
            const now = Date.now()
            if (await isBlocked(store, 'ip', clientKey(ctx.request), now)) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '请求过于频繁，请稍后重试', 403)
            }
            if (await isBlocked(store, 'username', username, now)) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '该账号已被临时封禁', 403)
            }
            const localUser = await authenticateLocal(username, password)
            if (localUser === null) {
                await recordFailure(store, config, 'ip', clientKey(ctx.request), now)
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '用户名或密码错误', 401)
            }
            await clearUserBlocks(store, localUser.uid)
            await ensureUser(localUser.uid)
            const doc = await createSession(store, config, localUser.uid, 'local', now)
            ctx.scope.sid = doc.sid
            ctx.scope.uid = localUser.uid
            ctx.scope.cookie = { value: buildSessionCookie(doc.sid, config.sessionTtlSeconds, isCrossSite(ctx.request)) }
            const base = await assembleUser(localUser.uid)
            const user = {
                ...base,
                nickname: localUser.nickname.length > 0 ? localUser.nickname : base.nickname,
                avatar: localUser.avatar.length > 0 ? localUser.avatar : base.avatar,
            }
            if (isRefreshEnabled) {
                const issued = await issueRefreshToken(store, localUser.uid, doc.sid, now, config.refreshTtlSeconds)
                ctx.scope.refreshCookie = {
                    value: buildRefreshCookie(issued.token, config.refreshTtlSeconds, isCrossSite(ctx.request)),
                }
            }
            const result: LoginResult = {
                sessionId: doc.sid,
                csrfToken: issueCsrfToken(config, doc.sid),
                user,
                registrationStatus: 'registered',
            }
            return okResult(ctx.scope.requestId, result)
        },
    }

    /** POST /auth/refresh：一次性刷新令牌轮换，签发新会话与新 refreshToken */
    const refresh: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/refresh',
        handler: async (ctx) => {
            if (!isRefreshEnabled) return failResult(ctx.scope.requestId, 'NOT_FOUND', '接口不存在', 404)
            const limited = await enforceLimit(ctx, 'refresh', clientKey(ctx.request), config.loginRateLimit)
            if (limited !== null) return limited
            const token = readRefreshCookie(ctx.request.headers['cookie'])
            if (token === null) {
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '缺少刷新令牌', 401)
            }
            const now = Date.now()
            const consumed = await consumeRefreshToken(store, token, now)
            if (consumed === null) {
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '刷新令牌无效或已使用', 401)
            }
            const isCrossSiteRequest = isCrossSite(ctx.request)
            const doc = await createSession(store, config, consumed.uid, 'refresh', now)
            const issued = await issueRefreshToken(store, consumed.uid, doc.sid, now, config.refreshTtlSeconds)
            ctx.scope.sid = doc.sid
            ctx.scope.uid = consumed.uid
            ctx.scope.cookie = { value: buildSessionCookie(doc.sid, config.sessionTtlSeconds, isCrossSiteRequest) }
            ctx.scope.refreshCookie = { value: buildRefreshCookie(issued.token, config.refreshTtlSeconds, isCrossSiteRequest) }
            const user = await assembleUser(consumed.uid)
            const result: RefreshResult = {
                csrfToken: issueCsrfToken(config, doc.sid),
                user,
            }
            return okResult(ctx.scope.requestId, result)
        },
    }

    /** GET /auth/session：探测并按需续期 */
    const sessionCheck: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'GET',
        path: '/session',
        handler: async (ctx) => {
            const sid = readSessionCookie(ctx.request.headers['cookie'])
            if (sid === null) return okResult(ctx.scope.requestId, null)
            const resolved = await resolveAndRenew(store, config, sid, Date.now())
            if (resolved === null) return okResult(ctx.scope.requestId, null)
            ctx.scope.sid = resolved.sid
            ctx.scope.uid = resolved.uid
            if (resolved.renewed) {
                ctx.scope.cookie = { value: buildSessionCookie(resolved.sid, config.sessionTtlSeconds, isCrossSite(ctx.request)) }
            }
            const user = await assembleUser(resolved.uid)
            const state: SessionState = {
                authenticated: true,
                uid: resolved.uid,
                csrfToken: issueCsrfToken(config, resolved.sid),
                user,
                permissions: user.permissions,
            }
            return okResult(ctx.scope.requestId, state)
        },
    }

    /** POST /auth/logout：撤销会话并下发过期 Cookie；已有会话时校验 CSRF */
    const logout: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/logout',
        handler: async (ctx) => {
            const sid = readSessionCookie(ctx.request.headers['cookie'])
            if (sid !== null) {
                const csrfToken = ctx.request.headers['x-csrf-token'] ?? ''
                if (!verifyCsrfToken(config, sid, csrfToken)) {
                    return failResult(ctx.scope.requestId, 'FORBIDDEN', 'CSRF 校验失败', 403)
                }
                const sidDoc = await store.getSession(sid)
                await store.revokeSession(sid)
                const bearer = extractBearerToken(ctx.request.headers['authorization'])
                if (bearer !== null) {
                    await revoker.revoke(fingerprintOf(bearer), sidDoc?.uid ?? '', 'logout', ctx.request.startedAt)
                }
            }
            const isCrossSiteRequest = isCrossSite(ctx.request)
            if (isRefreshEnabled) {
                const refreshToken = readRefreshCookie(ctx.request.headers['cookie'])
                if (refreshToken !== null) await consumeRefreshToken(store, refreshToken, ctx.request.startedAt)
                ctx.scope.refreshCookie = { value: buildRefreshCookie('', config.refreshTtlSeconds, isCrossSiteRequest, true) }
            }
            ctx.scope.cookie = { value: buildSessionCookie('', config.sessionTtlSeconds, isCrossSiteRequest, true) }
            return okResult(ctx.scope.requestId, { ok: true })
        },
    }

    /**
     * POST /auth/password：密码变更后的会话联动。
     * 客户端经 SDK resetPasswordForOld 改密成功后调用本端点，吊销该用户全部会话并清除 Cookie，
     * 强制所有设备（含当前）重新登录；要求有效会话与 CSRF 校验。
     */
    const passwordChanged: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/password',
        handler: async (ctx) => {
            const sid = readSessionCookie(ctx.request.headers['cookie'])
            if (sid === null) {
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '未登录或会话已失效', 401)
            }
            const resolved = await resolveAndRenew(store, config, sid, Date.now())
            if (resolved === null) {
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '未登录或会话已失效', 401)
            }
            const csrfToken = ctx.request.headers['x-csrf-token'] ?? ''
            if (!verifyCsrfToken(config, resolved.sid, csrfToken)) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', 'CSRF 校验失败', 403)
            }
            await store.revokeByUid(resolved.uid)
            const isCrossSiteRequest = isCrossSite(ctx.request)
            if (isRefreshEnabled) {
                await revokeRefreshTokensByUid(store, resolved.uid)
                ctx.scope.refreshCookie = { value: buildRefreshCookie('', config.refreshTtlSeconds, isCrossSiteRequest, true) }
            }
            ctx.scope.sid = resolved.sid
            ctx.scope.uid = resolved.uid
            ctx.scope.cookie = { value: buildSessionCookie('', config.sessionTtlSeconds, isCrossSiteRequest, true) }
            return okResult(ctx.scope.requestId, { ok: true })
        },
    }

    /**
     * POST /auth/login/failure：失败计数与封禁。
     * 仅按服务端可信的客户端 IP 维度计数；username 由客户端上报可被任意伪造，
     * 不据此封禁账号，避免攻击者伪造他人用户名造成账号拒绝服务。
     */
    const loginFailure: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/login/failure',
        handler: async (ctx) => {
            const limited = await enforceLimit(ctx, 'login-failure', clientKey(ctx.request), config.loginRateLimit)
            if (limited !== null) return limited
            const body = parseJsonObject(ctx.request.rawBody)
            const username = readString(body, 'username') ?? ''
            if (username.length === 0) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '缺少 username')
            }
            const now = Date.now()
            const isIpBlocked = await recordFailure(store, config, 'ip', clientKey(ctx.request), now)
            if (isIpBlocked) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '登录尝试过多，已被临时封禁')
            }
            const result: LoginFailureResult = { details: { blocked: false } }
            return okResult(ctx.scope.requestId, result)
        },
    }

    return [cloudbaseLogin, localLogin, refresh, sessionCheck, logout, loginFailure, passwordChanged]
}

/** 判断是否跨站：Origin 与 Host 不一致时同一站策略失效，需 SameSite=None */
function isCrossSite(request: CloudFunctionRequest): boolean {
    const origin = request.headers['origin']
    if (origin === undefined || origin.length === 0) return false
    const host = request.headers['host']
    if (host === undefined || host.length === 0) return false
    try {
        return new URL(origin).host !== host
    } catch {
        return false
    }
}
