/**
 * 系统配置守卫：来源白名单、管理 Bearer、JSON 内容类型、限流与租户解析。
 * 复用约定：管理密钥校验委托 lib/config（常量时间），令牌桶与 Bearer 解析取自 runtime/middleware；
 * 沿用 wechat 管理面「来源 → 密钥 → 限流」顺序。
 * 关键约束：管理面必须鉴权，公开面仅限流；租户由请求参数解析后回填，未解析时 handler 拒绝。
 */
import { createRateLimiter, extractBearerToken, sha256Hex, type HttpGuard } from 'cloudbaseone/runtime/middleware'
import type { OptionsScope } from './context'
import { getConfig, isAdminKeyValid } from '../lib/config'
import { OPTION_MESSAGES } from '../lib/messages'
import { OptionsRequestError } from '../lib/response'
import { createSessionAuthStore, resolveSessionIdentity, type SessionAuthStore } from '../lib/session-auth'
import { readBody, readStringField } from '../routes/fields'

const limiter = createRateLimiter({
    limited: (retryAfterSeconds: number): Error => new OptionsRequestError(
        429, 'RATE_LIMITED', OPTION_MESSAGES.rateLimited, true, retryAfterSeconds,
    ),
})

function isIpAllowed(ip: string | null, rules: readonly string[] | null): boolean {
    if (rules === null || rules.length === 0) return true
    if (ip === null) return false
    return rules.some((rule) => {
        if (!rule.includes('/')) return ip === rule
        const [network, bitsRaw] = rule.split('/')
        if (network === undefined || bitsRaw === undefined) return false
        const bits = Number(bitsRaw)
        const toInt = (value: string): number => value.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0
        const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
        return (toInt(ip) & mask) === (toInt(network) & mask)
    })
}

export function createCidrGuard(): HttpGuard<OptionsScope> {
    return (_request, scope): void => {
        if (!isIpAllowed(scope.clientIp, getConfig().allowedCidrs)) {
            throw new OptionsRequestError(403, 'AUTH_FORBIDDEN', OPTION_MESSAGES.sourceForbidden)
        }
    }
}

/**
 * 管理面守卫：优先管理密钥（服务端调用），否则走会话鉴权（浏览器用户）。
 * 会话模式要求 CSRF 校验通过且会话权限码包含 requiredPermission。
 */
export function createAdminGuard(requiredPermission?: string, sessionStore: SessionAuthStore = createSessionAuthStore()): HttpGuard<OptionsScope> {
    return async (request, scope): Promise<void> => {
        const bearer = extractBearerToken(request.headers['authorization'] ?? '')
        if (bearer !== null) {
            if (!isAdminKeyValid(bearer)) throw new OptionsRequestError(401, 'AUTH_INVALID', OPTION_MESSAGES.authInvalid)
            scope.authMode = 'admin'
            scope.keyId = sha256Hex(bearer).slice(0, 8)
            return
        }
        const config = getConfig()
        if (config.csrfSecret === null) {
            throw new OptionsRequestError(401, 'AUTH_MISSING', OPTION_MESSAGES.authMissing)
        }
        const identity = await resolveSessionIdentity(
            sessionStore,
            config.csrfSecret,
            request.headers['cookie'],
            request.headers['x-csrf-token'],
            Date.now(),
        )
        if (identity === null) throw new OptionsRequestError(401, 'AUTH_INVALID', OPTION_MESSAGES.authInvalid)
        if (requiredPermission !== undefined && !identity.permissions.includes(requiredPermission)) {
            throw new OptionsRequestError(403, 'AUTH_FORBIDDEN', OPTION_MESSAGES.permissionDenied)
        }
        scope.authMode = 'session'
        scope.sessionUid = identity.uid
        scope.keyId = sha256Hex(identity.sid).slice(0, 8)
    }
}

export function createInternalGuard(): HttpGuard<OptionsScope> {
    return (request, scope): void => {
        const token = extractBearerToken(request.headers['authorization'] ?? '')
        if (token === null) throw new OptionsRequestError(401, 'AUTH_INVALID', OPTION_MESSAGES.authMissing)
        if (!isAdminKeyValid(token)) throw new OptionsRequestError(401, 'AUTH_INVALID', OPTION_MESSAGES.authInvalid)
        scope.authMode = 'internal'
        scope.keyId = sha256Hex(token).slice(0, 8)
    }
}

export function createJsonGuard(): HttpGuard<OptionsScope> {
    return (request): void => {
        if (request.method !== 'POST' && request.method !== 'PATCH' && request.method !== 'PUT') return
        if (!(request.headers['content-type'] ?? '').toLowerCase().includes('application/json')) {
            throw new OptionsRequestError(415, 'CONTENT_TYPE_INVALID', OPTION_MESSAGES.contentTypeInvalid)
        }
    }
}

export function createRateGuard(kind: 'admin' | 'public' | 'internal'): HttpGuard<OptionsScope> {
    return (_request, scope): void => {
        limiter.take(`${kind}:${scope.keyId ?? scope.clientIp ?? 'unknown'}`, 60, 120)
    }
}

/** 租户解析守卫：从 body 或 query 取 tenantId，缺失时拒绝 */
export function createTenantGuard(source: 'body' | 'query'): HttpGuard<OptionsScope> {
    return (request, scope): void => {
        const raw = source === 'body'
            ? readStringField(readBody(request), 'tenantId')
            : request.query['tenantId']
        if (raw === undefined || raw.length === 0) {
            throw new OptionsRequestError(400, 'PARAMS_INVALID', '缺少 tenantId')
        }
        scope.tenantId = raw
    }
}
