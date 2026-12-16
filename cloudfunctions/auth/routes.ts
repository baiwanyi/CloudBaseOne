/**
 * 认证路由处理器：换票、会话探测、登出与失败上报的业务编排。
 * 复用约定：依赖经工厂注入（配置/store/验签器/资料查询/权限查询），handler 只编排不接触 SDK 与数据库细节。
 * 关键约束：换票仅当验签 uid 与请求 uid 一致才建会话；会话解析经平台按 uid 复核；写回 Cookie 由 scope 传递。
 */
import {
    ApiCode,
    type AuthUser,
    type LoginFailureResult,
    type LoginResult,
    type SessionState,
} from '@packages/contracts'
import { clearUserBlocks, isBlocked, recordFailure } from './lib/lockout'
import { AuthRequestError, failResult, okResult } from './lib/response'
import {
    buildSessionCookie,
    createSession,
    issueCsrfToken,
    readSessionCookie,
    resolveAndRenew,
    verifyCsrfToken,
} from './lib/session'
import type { AuthFunctionConfig } from './lib/config'
import type { AuthStore } from './lib/store'
import type { AuthScope } from './middleware/context'
import type { RouteDefinition } from 'cloudbaseone/runtime/core'
import type { CloudFunctionRequest } from 'cloudbaseone/runtime/middleware'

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
}

/** 统一响应载荷形状 */
interface AuthPayload {
    code: number
    message: string
    data: unknown
    requestId: string
    timestamp: number
}

/** 从请求体解析 JSON 对象；非法或空体抛 400 */
function readJsonObject(request: CloudFunctionRequest): Record<string, unknown> {
    try {
        const parsed: unknown = JSON.parse(request.rawBody || '{}')
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            throw new Error('bad body')
        }
        return parsed as Record<string, unknown>
    } catch {
        throw new AuthRequestError(400, ApiCode.BAD_REQUEST, '请求体必须是 JSON 对象')
    }
}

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
    const { config, store, verifier, profile, permissions, ensureUser } = deps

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
        path: '/auth/cloudbase/login',
        handler: async (ctx) => {
            const body = readJsonObject(ctx.request)
            const inputUid = readString(body, 'uid') ?? ''
            const provider = readString(body, 'provider') ?? ''
            const authHeader = ctx.request.headers['authorization'] ?? ''
            const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''
            if (bearer.length === 0 || inputUid.length === 0) {
                return failResult(ctx.scope.requestId, ApiCode.UNAUTHORIZED, '缺少有效凭证', 401)
            }
            const verifiedUid = await verifier(bearer)
            if (verifiedUid === null || verifiedUid !== inputUid) {
                return failResult(ctx.scope.requestId, ApiCode.UNAUTHORIZED, '身份校验失败', 401)
            }
            const now = Date.now()
            if (await isBlocked(store, 'ip', clientKey(ctx.request), now)) {
                return failResult(ctx.scope.requestId, ApiCode.FORBIDDEN, '请求过于频繁，请稍后重试', 403)
            }
            if (await isBlocked(store, 'username', verifiedUid, now)) {
                return failResult(ctx.scope.requestId, ApiCode.FORBIDDEN, '该账号已被临时封禁', 403)
            }
            await clearUserBlocks(store, verifiedUid)
            await ensureUser(verifiedUid)
            const doc = await createSession(store, config, verifiedUid, provider, now)
            ctx.scope.sid = doc.sid
            ctx.scope.uid = verifiedUid
            ctx.scope.cookie = { value: buildSessionCookie(doc.sid, config.sessionTtlSeconds, isCrossSite(ctx.request)) }
            const user = await assembleUser(verifiedUid)
            const result: LoginResult = {
                sessionId: doc.sid,
                csrfToken: issueCsrfToken(config, doc.sid),
                user,
                registrationStatus: 'registered',
            }
            return okResult(ctx.scope.requestId, result)
        },
    }

    /** GET /auth/session：探测并按需续期 */
    const sessionCheck: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'GET',
        path: '/auth/session',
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
        path: '/auth/logout',
        handler: async (ctx) => {
            const sid = readSessionCookie(ctx.request.headers['cookie'])
            if (sid !== null) {
                const csrfToken = ctx.request.headers['x-csrf-token'] ?? ''
                if (!verifyCsrfToken(config, sid, csrfToken)) {
                    return failResult(ctx.scope.requestId, ApiCode.FORBIDDEN, 'CSRF 校验失败', 403)
                }
                await store.revokeSession(sid)
            }
            ctx.scope.cookie = { value: buildSessionCookie('', config.sessionTtlSeconds, isCrossSite(ctx.request), true) }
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
        path: '/auth/password',
        handler: async (ctx) => {
            const sid = readSessionCookie(ctx.request.headers['cookie'])
            if (sid === null) {
                return failResult(ctx.scope.requestId, ApiCode.UNAUTHORIZED, '未登录或会话已失效', 401)
            }
            const resolved = await resolveAndRenew(store, config, sid, Date.now())
            if (resolved === null) {
                return failResult(ctx.scope.requestId, ApiCode.UNAUTHORIZED, '未登录或会话已失效', 401)
            }
            const csrfToken = ctx.request.headers['x-csrf-token'] ?? ''
            if (!verifyCsrfToken(config, resolved.sid, csrfToken)) {
                return failResult(ctx.scope.requestId, ApiCode.FORBIDDEN, 'CSRF 校验失败', 403)
            }
            await store.revokeByUid(resolved.uid)
            ctx.scope.sid = resolved.sid
            ctx.scope.uid = resolved.uid
            ctx.scope.cookie = { value: buildSessionCookie('', config.sessionTtlSeconds, isCrossSite(ctx.request), true) }
            return okResult(ctx.scope.requestId, { ok: true })
        },
    }

    /** POST /auth/login/failure：失败计数与封禁 */
    const loginFailure: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/auth/login/failure',
        handler: async (ctx) => {
            const body = readJsonObject(ctx.request)
            const username = readString(body, 'username') ?? ''
            if (username.length === 0) {
                return failResult(ctx.scope.requestId, ApiCode.BAD_REQUEST, '缺少 username')
            }
            const now = Date.now()
            const isIpBlocked = await recordFailure(store, config, 'ip', clientKey(ctx.request), now)
            const isUserBlocked = await recordFailure(store, config, 'username', username, now)
            if (isIpBlocked || isUserBlocked) {
                return failResult(ctx.scope.requestId, ApiCode.FORBIDDEN, '登录尝试过多，已被临时封禁')
            }
            const result: LoginFailureResult = { details: { blocked: false } }
            return okResult(ctx.scope.requestId, result)
        },
    }

    return [cloudbaseLogin, sessionCheck, logout, loginFailure, passwordChanged]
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
