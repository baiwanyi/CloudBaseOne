/**
 * 认证路由处理器：换票、会话探测、登出与失败上报的业务编排。
 * 复用约定：依赖经工厂注入（配置/store/验签器/资料查询/权限查询），handler 只编排不接触 SDK 与数据库细节。
 * 关键约束：换票仅当验签 uid 与请求 uid 一致才建会话；写操作由 scope 传递 Cookie；刷新令牌经 CAS 原子消费并维持家族撤销；
 * 写端点统一校验 JSON 内容类型与跨站来源白名单；登录成功吊销该用户旧会话（单端顶号）；账号维度封禁仅用于本地登录，换票仅按 IP 封禁。
 */
import { extractBearerToken, isEqualDigest, parseJsonObject, sha256Hex } from 'cloudfunctionone/runtime/middleware'
import {
    type AuthUser,
    type LoginFailureResult,
    type LoginResult,
    type RefreshResult,
    type SessionState,
} from '@packages/contracts'
import type { LoginAlertRecord } from '@packages/fn'
import { readVerifiedProfile } from './lib/admin-verifier'
import { assertUsername, MAX_PASSWORD_LENGTH, MIN_LOCAL_PASSWORD_LENGTH } from './lib/local-auth'
import { clearUsernameBlocks, isBlocked, recordFailure } from './lib/lockout'
import { raiseLoginAlert, recordLoginLog, type LoginLogInput } from './lib/login-log.service'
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
import type { AuthStore, SessionDoc } from './lib/store'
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
    /** 读取 cms.users.password_changed_at（毫秒），用于会话基线与换票 iat 校验 */
    readonly passwordChangedAt: (uid: string) => Promise<number | null>
    /** 标记密码已变更并返回新的变更时间（毫秒） */
    readonly markPasswordChanged: (uid: string) => Promise<number>
    readonly limiter: RateLimiter
    readonly revoker: TicketRevoker
    /** 本地身份校验：返回用户 uid 与展示资料，失败返回 null */
    readonly authenticateLocal: (
        username: string,
        password: string,
    ) => Promise<{
        uid: string
        nickname: string
        avatar: string
    } | null>
    /** 本地账号自助注册：重名冲突等业务错误由实现方抛出 AuthRequestError */
    readonly registerLocal: (username: string, password: string) => Promise<{ uid: string }>
    /** 角色分配：按 uid 更新 role_key，用户或角色不存在返回 null */
    readonly updateUserRole: (uid: string, role: string) => Promise<{ uid: string; roleKey: string } | null>
    /** 是否签发移动端刷新令牌，由配置开关控制 */
    readonly refreshEnabled: boolean
    /** 登录日志写入器，缺省使用文档库实现 */
    readonly writeLoginLog?: (requestId: string, input: LoginLogInput) => Promise<void>
    /** IP 告警写入器，缺省使用文档库实现 */
    readonly writeLoginAlert?: (input: Omit<LoginAlertRecord, 'timestamp'>) => Promise<void>
}

/** 统一响应载荷形状：V4 四字段包络 */
type AuthPayload = FunctionResponse<unknown, string>

/** 允许的登录方式白名单：provider 仅作记录字段，非法值拒绝写入 */
const LOGIN_PROVIDERS: ReadonlySet<string> = new Set([
    'password',
    'email',
    'sms',
    'google',
    'wechat',
    'github',
    'oauth',
    'local',
])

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
    const passwordChangedAt = deps.passwordChangedAt
    const markPasswordChanged = deps.markPasswordChanged
    const registerLocal = deps.registerLocal
    const updateUserRole = deps.updateUserRole
    const isRefreshEnabled = deps.refreshEnabled
    const writeLoginLog =
        deps.writeLoginLog ??
        ((requestId: string, input: LoginLogInput): Promise<void> => recordLoginLog(() => config, requestId, input))
    const writeLoginAlert =
        deps.writeLoginAlert ??
        ((input: Omit<LoginAlertRecord, 'timestamp'>): Promise<void> => raiseLoginAlert(() => config, input))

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
        return failResult(
            ctx.scope.requestId,
            'RATE_LIMITED',
            `请求过于频繁，请 ${decision.retryAfterSeconds} 秒后重试`,
            429,
        )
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

    /** 记录登录成功日志 */
    async function logLoginSuccess(
        ctx: { scope: AuthScope; request: CloudFunctionRequest },
        input: {
            readonly uid: string
            readonly username?: string | null
            readonly provider?: string | null
            readonly deviceFingerprint?: string | null
        },
    ): Promise<void> {
        await writeLoginLog(ctx.scope.requestId, {
            username: input.username ?? null,
            uid: input.uid,
            clientIp: ctx.request.clientIp,
            userAgent: ctx.request.headers['user-agent'] ?? null,
            deviceFingerprint: input.deviceFingerprint ?? null,
            status: 'success',
            failureReason: null,
            provider: input.provider ?? null,
        })
    }

    /** 记录登录失败日志与 IP 告警 */
    async function logLoginFailure(
        ctx: { scope: AuthScope; request: CloudFunctionRequest },
        input: {
            readonly username?: string | null
            readonly provider?: string | null
            readonly deviceFingerprint?: string | null
            readonly isBlocked: boolean
        },
    ): Promise<void> {
        const ip = clientKey(ctx.request)
        await writeLoginLog(ctx.scope.requestId, {
            username: input.username ?? null,
            uid: null,
            clientIp: ctx.request.clientIp,
            userAgent: ctx.request.headers['user-agent'] ?? null,
            deviceFingerprint: input.deviceFingerprint ?? null,
            status: 'failure',
            failureReason: input.isBlocked ? 'ip_blocked' : 'password_error',
            provider: input.provider ?? null,
        })
        if (input.isBlocked) {
            await writeLoginAlert({
                dimension: 'ip',
                key: ip,
                reason: 'ip_blocked',
                clientIp: ctx.request.clientIp,
                username: input.username ?? null,
            })
        }
    }

    /**
     * 吊销刷新令牌家族：仅当 token 摘要与 jti 对应文档匹配、归属一致，且（重放场景）该文档已被消费时才吊销。
     * 避免任意构造或仅知晓 jti 的请求吊销他人刷新家族。
     */
    async function revokeRefreshFamilyByToken(
        token: string,
        expectedUid: string | null,
        requireConsumed: boolean,
    ): Promise<void> {
        const jti = refreshTokenJti(token)
        if (jti === null) return
        const doc = await store.getRefreshToken(jti)
        if (doc === null) return
        if (!isEqualDigest(doc.tokenHash, sha256Hex(token))) return
        if (expectedUid !== null && doc.uid !== expectedUid) return
        if (requireConsumed && doc.revoked !== true) return
        await store.revokeRefreshTokensByFamily(doc.familyId)
    }

    /** POST /auth/cloudbase/login：验签换票 */
    const cloudbaseLogin: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/cloudbase/login',
        handler: async (ctx) => {
            const limited = await enforceLimit(ctx, 'login', clientKey(ctx.request), config.loginRateLimit)
            if (limited !== null) return limited
            const untrusted = rejectUntrustedWrite(ctx.request, config, ctx.scope.requestId)
            if (untrusted !== null) return untrusted
            const body = parseJsonObject(ctx.request.rawBody)
            const inputUid = readString(body, 'uid') ?? ''
            const provider = readString(body, 'provider') ?? ''
            if (!LOGIN_PROVIDERS.has(provider)) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '登录方式不合法')
            }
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
            await ensureUser(verifiedUid)
            // 单端顶号：新登录成功后吊销该用户全部旧会话与刷新令牌
            await store.revokeByUid(verifiedUid)
            await revokeRefreshTokensByUid(store, verifiedUid)
            const baselinePasswordChangedAt = await passwordChangedAt(verifiedUid)
            const doc = await createSession(
                store,
                config,
                verifiedUid,
                provider,
                now,
                undefined,
                baselinePasswordChangedAt,
            )
            ctx.scope.sid = doc.sid
            ctx.scope.uid = verifiedUid
            ctx.scope.cookie = {
                value: buildSessionCookie(doc.sid, config.sessionTtlSeconds, isCrossSite(ctx.request)),
            }
            const user = await assembleUser(verifiedUid)
            if (isRefreshEnabled) {
                const issued = await issueRefreshToken(
                    store,
                    verifiedUid,
                    doc.sid,
                    now,
                    config.refreshTtlSeconds,
                    undefined,
                    now + config.absoluteSessionTtlSeconds * 1000,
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
            await logLoginSuccess(ctx, {
                uid: verifiedUid,
                username: readVerifiedProfile(verifiedUid)?.email ?? null,
                provider,
                deviceFingerprint: readString(body, 'deviceFingerprint'),
            })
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
            const untrusted = rejectUntrustedWrite(ctx.request, config, ctx.scope.requestId)
            if (untrusted !== null) return untrusted
            const body = parseJsonObject(ctx.request.rawBody)
            const username = readString(body, 'username') ?? ''
            const password = readString(body, 'password') ?? ''
            if (username.length === 0 || password.length === 0) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '缺少用户名或密码')
            }
            if (password.length > MAX_PASSWORD_LENGTH) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '密码长度不合法')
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
                // IP 与账号双维度累计，防止多 IP 轮换对单账号持续撞库
                const isIpBlocked = await recordFailure(store, config, 'ip', clientKey(ctx.request), now)
                await recordFailure(store, config, 'username', username, now)
                await logLoginFailure(ctx, { username, provider: 'local', isBlocked: isIpBlocked })
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '用户名或密码错误', 401)
            }
            await clearUsernameBlocks(store, username)
            await ensureUser(localUser.uid)
            // 单端顶号：新登录成功后吊销该用户全部旧会话与刷新令牌
            await store.revokeByUid(localUser.uid)
            await revokeRefreshTokensByUid(store, localUser.uid)
            const baselinePasswordChangedAt = await passwordChangedAt(localUser.uid)
            const doc = await createSession(
                store,
                config,
                localUser.uid,
                'local',
                now,
                undefined,
                baselinePasswordChangedAt,
            )
            ctx.scope.sid = doc.sid
            ctx.scope.uid = localUser.uid
            ctx.scope.cookie = {
                value: buildSessionCookie(doc.sid, config.sessionTtlSeconds, isCrossSite(ctx.request)),
            }
            const base = await assembleUser(localUser.uid)
            const user = {
                ...base,
                nickname: localUser.nickname.length > 0 ? localUser.nickname : base.nickname,
                avatar: localUser.avatar.length > 0 ? localUser.avatar : base.avatar,
            }
            if (isRefreshEnabled) {
                const issued = await issueRefreshToken(
                    store,
                    localUser.uid,
                    doc.sid,
                    now,
                    config.refreshTtlSeconds,
                    undefined,
                    now + config.absoluteSessionTtlSeconds * 1000,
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
            await logLoginSuccess(ctx, { uid: localUser.uid, username, provider: 'local' })
            return okResult(ctx.scope.requestId, result)
        },
    }

    /** POST /auth/local/register：本地账号自助注册（不自动建立会话，注册后走 /auth/local/login） */
    const localRegister: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/local/register',
        handler: async (ctx) => {
            const limited = await enforceLimit(
                ctx,
                'local-register',
                clientKey(ctx.request),
                Math.min(5, config.loginRateLimit),
            )
            if (limited !== null) return limited
            const untrusted = rejectUntrustedWrite(ctx.request, config, ctx.scope.requestId)
            if (untrusted !== null) return untrusted
            const body = parseJsonObject(ctx.request.rawBody)
            const username = readString(body, 'username') ?? ''
            const password = readString(body, 'password') ?? ''
            if (username.length === 0 || password.length === 0) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '缺少用户名或密码')
            }
            if (password.length < MIN_LOCAL_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
                return failResult(
                    ctx.scope.requestId,
                    'BAD_REQUEST',
                    `密码长度需为 ${MIN_LOCAL_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} 位`,
                )
            }
            try {
                assertUsername(username)
            } catch {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '用户名仅允许字母、数字及 . _ @ -，长度 1-64')
            }
            const now = Date.now()
            if (await isBlocked(store, 'ip', clientKey(ctx.request), now)) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '请求过于频繁，请稍后重试', 403)
            }
            const created = await registerLocal(username, password)
            return okResult(ctx.scope.requestId, { uid: created.uid, username })
        },
    }

    /**
     * POST /auth/admin/role：角色分配（需登录会话、CSRF 与 user:manage 权限）。
     * 禁止修改当前登录账号自身角色，避免管理员误操作导致权限丢失。
     */
    const roleUpdate: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/admin/role',
        handler: async (ctx) => {
            const untrusted = rejectUntrustedWrite(ctx.request, config, ctx.scope.requestId)
            if (untrusted !== null) return untrusted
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
            const limitDecision = await limiter.check(
                `auth:role:${resolved.uid}`,
                Math.min(10, config.loginRateLimit),
                config.rateLimitWindowSeconds * 1000,
                ctx.request.startedAt,
            )
            if (!limitDecision.allowed) {
                return limitDecision.storageError === true
                    ? failResult(ctx.scope.requestId, 'SERVICE_UNAVAILABLE', '认证服务暂时不可用，请稍后重试', 503)
                    : failResult(
                          ctx.scope.requestId,
                          'RATE_LIMITED',
                          `请求过于频繁，请 ${limitDecision.retryAfterSeconds} 秒后重试`,
                          429,
                      )
            }
            const operatorPermissions = await permissions(resolved.uid)
            if (!operatorPermissions.includes('user:manage')) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '权限不足，无法分配角色', 403)
            }
            const body = parseJsonObject(ctx.request.rawBody)
            const targetUid = readString(body, 'uid') ?? ''
            const role = readString(body, 'role') ?? ''
            if (targetUid.length === 0 || targetUid.length > 128) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '目标用户不合法')
            }
            if (!/^[A-Za-z0-9_-]{1,64}$/u.test(role)) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '角色不合法')
            }
            if (targetUid === resolved.uid) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '不能修改当前登录账号的角色', 403)
            }
            const updated = await updateUserRole(targetUid, role)
            if (updated === null) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '用户或角色不存在')
            }
            console.info(
                JSON.stringify({
                    '[Auth]': 'role_update',
                    requestId: ctx.scope.requestId,
                    operatorPrefix: resolved.uid.slice(0, 8),
                    targetPrefix: targetUid.slice(0, 8),
                    role: updated.roleKey,
                }),
            )
            return okResult(ctx.scope.requestId, { uid: updated.uid, role: updated.roleKey })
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
                await revokeRefreshFamilyByToken(token, null, true)
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '刷新令牌无效或已使用', 401)
            }
            const previousSession = await store.getSession(consumed.sessionId)
            await store.revokeSession(consumed.sessionId)
            const isCrossSiteRequest = isCrossSite(ctx.request)
            const doc = await createSession(
                store,
                config,
                consumed.uid,
                'refresh',
                now,
                consumed.absoluteExpiresAt,
                previousSession?.passwordChangedAt ?? null,
            )
            const issued = await issueRefreshToken(
                store,
                consumed.uid,
                doc.sid,
                now,
                config.refreshTtlSeconds,
                consumed.familyId,
                consumed.absoluteExpiresAt,
            )
            ctx.scope.sid = doc.sid
            ctx.scope.uid = consumed.uid
            ctx.scope.cookie = { value: buildSessionCookie(doc.sid, config.sessionTtlSeconds, isCrossSiteRequest) }
            ctx.scope.refreshCookie = {
                value: buildRefreshCookie(issued.token, config.refreshTtlSeconds, isCrossSiteRequest),
            }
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
                ctx.scope.cookie = {
                    value: buildSessionCookie(resolved.sid, config.sessionTtlSeconds, isCrossSite(ctx.request)),
                }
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
            const untrusted = rejectUntrustedWrite(ctx.request, config, ctx.scope.requestId)
            if (untrusted !== null) return untrusted
            const sid = readSessionCookie(ctx.request.headers['cookie'])
            let sidDoc: SessionDoc | null = null
            if (sid !== null) {
                const csrfToken = ctx.request.headers['x-csrf-token'] ?? ''
                if (!verifyCsrfToken(config, sid, csrfToken)) {
                    return failResult(ctx.scope.requestId, 'FORBIDDEN', 'CSRF 校验失败', 403)
                }
                sidDoc = await store.getSession(sid)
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
                    // 仅当 refresh 令牌摘要匹配且归属当前会话用户时吊销家族并标记消费
                    await revokeRefreshFamilyByToken(refreshToken, sidDoc?.uid ?? null, false)
                    if (sidDoc !== null) {
                        const jti = refreshTokenJti(refreshToken)
                        const refreshDoc = jti === null ? null : await store.getRefreshToken(jti)
                        if (refreshDoc !== null && refreshDoc.uid === sidDoc.uid) {
                            await consumeRefreshToken(store, refreshToken, ctx.request.startedAt)
                        }
                    } else {
                        await consumeRefreshToken(store, refreshToken, ctx.request.startedAt)
                    }
                }
                ctx.scope.refreshCookie = {
                    value: buildRefreshCookie('', config.refreshTtlSeconds, isCrossSiteRequest, true),
                }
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
            const untrusted = rejectUntrustedWrite(ctx.request, config, ctx.scope.requestId)
            if (untrusted !== null) return untrusted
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
                    : failResult(
                          ctx.scope.requestId,
                          'RATE_LIMITED',
                          `请求过于频繁，请 ${limiterDecision.retryAfterSeconds} 秒后重试`,
                          429,
                      )
            }
            const bearer = extractBearerToken(ctx.request.headers['authorization'])
            if (bearer === null) {
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '缺少有效凭证', 401)
            }
            const verifiedUid = await verifier(bearer)
            if (verifiedUid !== resolved.uid) {
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '身份校验失败', 401)
            }
            // verifier 成功时已将本次网关资料刷新进缓存，passwordChangedAt 为 null 表示网关未提供该字段
            const gatewayPasswordChangedAt = readVerifiedProfile(resolved.uid)?.passwordChangedAt ?? null
            const sidDoc = await store.getSession(resolved.sid)
            const baselinePasswordChangedAt = sidDoc?.passwordChangedAt ?? null
            const isEnforced = gatewayPasswordChangedAt !== null && baselinePasswordChangedAt !== null
            const isFreshChange =
                !isEnforced ||
                (gatewayPasswordChangedAt !== null &&
                    baselinePasswordChangedAt !== null &&
                    gatewayPasswordChangedAt > baselinePasswordChangedAt)
            if (!isFreshChange) {
                console.log(
                    `[Auth] ${ctx.scope.requestId} /auth/password uidPrefix=${resolved.uid.slice(0, 8)} enforced=${isEnforced} allowed=false`,
                )
                return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '未检测到密码变更', 401)
            }
            console.log(
                `[Auth] ${ctx.scope.requestId} /auth/password uidPrefix=${resolved.uid.slice(0, 8)} enforced=${isEnforced} allowed=true`,
            )
            // 先记录新的密码变更时间（失败则中止，不误报吊销成功），再吊销会话与刷新令牌并撤销当前令牌指纹
            await markPasswordChanged(resolved.uid)
            await revoker.revoke(fingerprintOf(bearer), resolved.uid, 'password_change', ctx.request.startedAt)
            await store.revokeByUid(resolved.uid)
            const isCrossSiteRequest = isCrossSite(ctx.request)
            if (isRefreshEnabled) {
                await revokeRefreshTokensByUid(store, resolved.uid)
                ctx.scope.refreshCookie = {
                    value: buildRefreshCookie('', config.refreshTtlSeconds, isCrossSiteRequest, true),
                }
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
            const untrusted = rejectUntrustedWrite(ctx.request, config, ctx.scope.requestId)
            if (untrusted !== null) return untrusted
            const body = parseJsonObject(ctx.request.rawBody)
            const username = readString(body, 'username') ?? ''
            if (username.length === 0) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '缺少 username')
            }
            if (username.length > 128) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '字段长度不合法')
            }
            const now = Date.now()
            // 已封禁时直接返回且不再累计，避免公开端点被用于无限延长封禁时间
            if (await isBlocked(store, 'ip', clientKey(ctx.request), now)) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '登录尝试过多，已被临时封禁')
            }
            const isIpBlocked = await recordFailure(store, config, 'ip', clientKey(ctx.request), now)
            await logLoginFailure(ctx, {
                username,
                provider: readString(body, 'provider'),
                deviceFingerprint: readString(body, 'deviceFingerprint'),
                isBlocked: isIpBlocked,
            })
            if (isIpBlocked) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '登录尝试过多，已被临时封禁')
            }
            const result: LoginFailureResult = { ok: true }
            return okResult(ctx.scope.requestId, result)
        },
    }

    /** 全局限流包裹所有端点，防止单 IP 高频探测 */
    return [
        cloudbaseLogin,
        localLogin,
        localRegister,
        refresh,
        sessionCheck,
        logout,
        loginFailure,
        passwordChanged,
        roleUpdate,
    ].map((route) => ({
        ...route,
        handler: async (ctx): Promise<DispatchResult<AuthPayload>> => {
            const limited = await enforceLimit(ctx, 'global', clientKey(ctx.request), config.globalRateLimit)
            return limited ?? (await route.handler(ctx))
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

/** 校验写请求：必须 JSON 内容类型；跨站来源必须命中精确白名单，防止登录/登出类 CSRF */
export function rejectUntrustedWrite(
    request: CloudFunctionRequest,
    config: AuthFunctionConfig,
    requestId: string,
): DispatchResult<AuthPayload> | null {
    const contentType = request.headers['content-type'] ?? ''
    if (!contentType.toLowerCase().includes('application/json')) {
        return failResult(requestId, 'FORBIDDEN', 'CSRF 校验失败', 403)
    }
    if (isCrossSite(request) && !isAllowedCrossSiteOrigin(request, config.corsOrigins)) {
        return failResult(requestId, 'FORBIDDEN', '来源不被允许', 403)
    }
    return null
}

/** 校验跨站 Origin 是否属于精确白名单 */
function isAllowedCrossSiteOrigin(request: CloudFunctionRequest, origins: readonly string[]): boolean {
    const origin = request.headers['origin']
    if (origin === undefined || origins.length === 0) return false
    const normalized = origin.toLowerCase()
    return origins.some((item) => item.toLowerCase() === normalized)
}
