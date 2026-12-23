/**
 * 认证路由处理器：换票、会话探测、登出与失败上报的业务编排。
 * 复用约定：依赖经工厂注入（配置/store/验签器/资料查询/权限查询），handler 只编排不接触 SDK 与数据库细节。
 * 关键约束：换票仅当验签 uid 与请求 uid 一致才建会话；写操作由 scope 传递 Cookie；刷新令牌经 CAS 原子消费并维持家族撤销。
 */
import { extractBearerToken, parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import {
    type AuthUser,
    type LoginFailureResult,
    type LoginResult,
    type RefreshResult,
    type SessionState,
} from '@packages/contracts'
import { readVerifiedProfile } from './lib/admin-verifier'
import { clearUserBlocks, isBlocked, recordFailure } from './lib/lockout'
import { consumeRefreshToken, issueRefreshToken, refreshTokenJti, revokeRefreshTokensByUid } from './lib/refresh'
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

    /** 限流判定：来源不可识别或存储异常返回 503，真实超限返回 429 */
    async function enforceLimit(
        ctx: { scope: AuthScope; request: CloudFunctionRequest },
        bucket: string,
        key: string,
        limit: number,
    ): Promise<DispatchResult<AuthPayload> | null> {
        if (ctx.request.clientIp === null) {
            return failResult(ctx.scope.requestId, 'SERVICE_UNAVAILABLE', '无法识别请求来源，请稍后重试', 503)
        }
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

    /** 吊销刷新令牌家族：重放检测或登出时调用，阻断历史轮换链复活 */
    async function revokeFamilyByJti(jti: string | null): Promise<void> {
        if (jti === null) return
        const doc = await store.getRefreshToken(jti)
        if (doc !== null) await store.revokeRefreshTokensByFamily(doc.familyId)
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
            const doc = await createSession(
                store, config, verifiedUid, provider, now,
                undefined, readVerifiedProfile(verifiedUid)?.updatedAt ?? null,
            )
            ctx.scope.sid = doc.sid
            ctx.scope.uid = verifiedUid
            ctx.scope.cookie = { value: buildSessionCookie(doc.sid, config.sessionTtlSeconds, isCrossSite(ctx.request)) }
            const user = await assembleUser(verifiedUid)
            if (isRefreshEnabled) {
                const issued = await issueRefreshToken(
                    store, verifiedUid, doc.sid, now, config.refreshTtlSeconds,
                    undefined, now + config.absoluteSessionTtlSeconds * 1000,
                )
                ctx.scope.refreshCookie = {
                    value: buildRefreshCookie(issued.token, config.refreshTtlSeconds, isCrossSite(ctx.request)),
                }
            }
            const result: LoginResult = {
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
                const issued = await issueRefreshToken(
                    store, localUser.uid, doc.sid, now, config.refreshTtlSeconds,
                    undefined, now + config.absoluteSessionTtlSeconds * 1000,
                )
                ctx.scope.refreshCookie = {
                    value: buildRefreshCookie(issued.token, config.refreshTtlSeconds, isCrossSite(ctx.request)),
                }
            }
            const result: LoginResult = {
                csrfToken: issueCsrfToken(config, doc.sid),
                user,
                registrationStatus: 'registered',
            }
            return okResult(ctx.scope.requestId, result)
        },
    }

    /** POST /auth/refresh：一次性刷新令牌轮换，撤销旧会话并保持家族绝对寿命 */
    const refresh: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/refresh',
        handler: async (ctx) => {
            if (!isRefreshEnabled) return failResult(ctx.scope.requestId, 'NOT_FOUND', '接口不存在', 404)
            const limited = await enforceLimit(ctx, 'refresh', clientKey(ctx.request), config.loginRateLimit)
            if (limited !== null) return limited
            const contentType = ctx.request.headers['content-type'] ?? ''
            if (!contentType.toLowerCase().includes('application/json')) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', 'CSRF 校验失败', 403)
            }
            if (isCrossSite(ctx.request) && !isAllowedCrossSiteOrigin(ctx.request, config.corsOrigins)) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '来源不被允许', 403)
            }
            const token = readRefreshCookie(ctx.request.headers['cookie'])
            if (token === null) {
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '缺少刷新令牌', 401)
            }
            const now = Date.now()
            const consumed = await consumeRefreshToken(store, token, now)
            if (consumed === null) {
                // 重放已消费令牌时吊销整个家族，阻断历史令牌继续换新会话
                await revokeFamilyByJti(refreshTokenJti(token))
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '刷新令牌无效或已使用', 401)
            }
            const previousSession = await store.getSession(consumed.sessionId)
            await store.revokeSession(consumed.sessionId)
            const isCrossSiteRequest = isCrossSite(ctx.request)
            const doc = await createSession(
                store, config, consumed.uid, 'refresh', now,
                consumed.absoluteExpiresAt, previousSession?.userUpdatedAt ?? null,
            )
            const issued = await issueRefreshToken(
                store, consumed.uid, doc.sid, now, config.refreshTtlSeconds,
                consumed.familyId, consumed.absoluteExpiresAt,
            )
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

    /** POST /auth/logout：撤销会话与刷新家族并下发过期 Cookie；已有会话时校验 CSRF */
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
                if (bearer !== null && sidDoc !== null) {
                    await revoker.revoke(fingerprintOf(bearer), sidDoc.uid, 'logout', ctx.request.startedAt)
                }
            }
            const isCrossSiteRequest = isCrossSite(ctx.request)
            if (isRefreshEnabled) {
                const refreshToken = readRefreshCookie(ctx.request.headers['cookie'])
                if (refreshToken !== null) {
                    await revokeFamilyByJti(refreshTokenJti(refreshToken))
                    await consumeRefreshToken(store, refreshToken, ctx.request.startedAt)
                }
                ctx.scope.refreshCookie = { value: buildRefreshCookie('', config.refreshTtlSeconds, isCrossSiteRequest, true) }
            }
            ctx.scope.cookie = { value: buildSessionCookie('', config.sessionTtlSeconds, isCrossSiteRequest, true) }
            return okResult(ctx.scope.requestId, { ok: true })
        },
    }

    /**
     * POST /auth/password：密码变更后的会话联动。
     * 要求有效会话、CSRF 与同 uid 的 SDK 访问令牌；网关提供用户资料更新时间时进一步强核验密码确实已变更。
     * 按 uid 限流并以 info 级输出脱敏审计摘要，防止该端点被滥用于全端踢出。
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
            const limiterDecision = await limiter.check(
                `auth:password:${resolved.uid}`,
                Math.min(5, config.loginRateLimit),
                config.rateLimitWindowSeconds * 1000,
                ctx.request.startedAt,
            )
            if (!limiterDecision.allowed) {
                return limiterDecision.storageError === true
                    ? failResult(ctx.scope.requestId, 'SERVICE_UNAVAILABLE', '认证服务暂时不可用，请稍后重试', 503)
                    : failResult(ctx.scope.requestId, 'RATE_LIMITED', `请求过于频繁，请 ${limiterDecision.retryAfterSeconds} 秒后重试`, 429)
            }
            const bearer = extractBearerToken(ctx.request.headers['authorization'])
            if (bearer === null) {
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '缺少有效凭证', 401)
            }
            const verifiedUid = await verifier(bearer)
            if (verifiedUid !== resolved.uid) {
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '身份校验失败', 401)
            }
            // verifier 成功时已将本次网关资料刷新进缓存，updatedAt 为 null 表示网关未提供该字段
            const currentUpdatedAt = readVerifiedProfile(resolved.uid)?.updatedAt ?? null
            const sidDoc = await store.getSession(resolved.sid)
            const baselineUpdatedAt = sidDoc?.userUpdatedAt ?? null
            const isEnforced = currentUpdatedAt !== null && baselineUpdatedAt !== null
            const isFreshChange = !isEnforced || (
                currentUpdatedAt !== null && baselineUpdatedAt !== null && currentUpdatedAt > baselineUpdatedAt
            )
            if (!isFreshChange) {
                console.log(`[Auth] ${ctx.scope.requestId} /auth/password uidPrefix=${resolved.uid.slice(0, 8)} enforced=${isEnforced} allowed=false`)
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '未检测到密码变更', 401)
            }
            console.log(`[Auth] ${ctx.scope.requestId} /auth/password uidPrefix=${resolved.uid.slice(0, 8)} enforced=${isEnforced} allowed=true`)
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

    /** 全局限流包裹所有端点，防止单 IP 高频探测 */
    return [cloudbaseLogin, localLogin, refresh, sessionCheck, logout, loginFailure, passwordChanged].map((route) => ({
        ...route,
        handler: async (ctx): Promise<DispatchResult<AuthPayload>> => {
            const limited = await enforceLimit(ctx, 'global', clientKey(ctx.request), config.globalRateLimit)
            return limited ?? await route.handler(ctx)
        },
    }))
}

/** 判断是否跨站：Origin 与 Host 不一致时同一站策略失效，需 SameSite=None */
function isCrossSite(request: CloudFunctionRequest): boolean {
    const origin = request.headers['origin']
    if (origin === undefined || origin.length === 0) return false
    const host = request.headers['host']
    if (host === undefined || host.length === 0) return false
    try {
        const originUrl = new URL(origin)
        const hostUrl = new URL(`https://${host}`)
        return originUrl.host.toLowerCase() !== hostUrl.host.toLowerCase()
    } catch {
        return false
    }
}

/** 校验跨站 Origin 是否属于精确白名单 */
function isAllowedCrossSiteOrigin(request: CloudFunctionRequest, origins: readonly string[]): boolean {
    const origin = request.headers['origin']
    if (origin === undefined || origins.length === 0) return false
    const normalized = origin.toLowerCase()
    return origins.some((item) => item.toLowerCase() === normalized)
}
