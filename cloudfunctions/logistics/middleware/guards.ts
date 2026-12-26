/**
 * 物流守卫：来源白名单、JSON 内容类型、会话权限、回调验签、限流与租户解析。
 * 复用约定：限流令牌桶与 Bearer 解析取自 runtime/middleware，与 content/options 同构。
 * 关键约束：管理接口必须会话鉴权且具备权限码；回调验签按 token+timestamp+nonce 字典序 sha1 校验并限制 5 分钟偏差；租户由固定单租户回填。
 */
import { createHash, timingSafeEqual } from 'node:crypto'
import { createRateLimiter, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import { createTenantIdentityResolver, isCidrAllowed, type TenantIdentity } from '@packages/fn'
import type { LogisticsScope } from './context'
import { getConfig } from '../lib/config'
import { LogisticsRequestError, LOGISTICS_MESSAGES } from '../lib/response'

const CALLBACK_TOKEN_MIN_LENGTH = 16
const CALLBACK_MAX_SKEW_SECONDS = 300
const MILLISECOND_THRESHOLD = 1_000_000_000_000

/** 回调签名：token、timestamp、nonce 字典序排序拼接后取 SHA-1 十六进制 */
export function computeCallbackSignature(token: string, timestamp: string, nonce: string): string {
    return createHash('sha1').update([token, timestamp, nonce].sort().join('')).digest('hex')
}

let tenantResolver: ((authorization: string | undefined) => Promise<TenantIdentity | null>) | null = null

/** 懒加载租户身份解析器：Bearer → 网关核验 → tenant_auth_resolve */
function resolveTenantSession(authorization: string | undefined): Promise<TenantIdentity | null> {
    if (tenantResolver === null) tenantResolver = createTenantIdentityResolver(getConfig())
    return tenantResolver(authorization)
}

const limiter = createRateLimiter({
    limited: (): Error => new LogisticsRequestError(429, 'RATE_LIMITED', LOGISTICS_MESSAGES.rateLimited),
})

export function createCidrGuard(): HttpGuard<LogisticsScope> {
    return (request): void => {
        const rules = getConfig().allowedCidrs
        if (!isCidrAllowed(request.clientIp ?? null, rules)) {
            throw new LogisticsRequestError(403, 'AUTH_FORBIDDEN', LOGISTICS_MESSAGES.sourceForbidden)
        }
    }
}

export function createJsonGuard(): HttpGuard<LogisticsScope> {
    return (request): void => {
        const contentType = request.headers['content-type'] ?? ''
        if (!contentType.toLowerCase().includes('application/json')) {
            throw new LogisticsRequestError(415, 'CONTENT_TYPE_INVALID', LOGISTICS_MESSAGES.contentTypeInvalid)
        }
    }
}

/** 会话权限守卫：校验 wbo_sid + CSRF + 权限码，回填 uid 与权限集合 */
export function createSessionGuard(requiredPermission: string): HttpGuard<LogisticsScope> {
    return async (request, scope): Promise<void> => {
        const identity = await resolveTenantSession(request.headers['authorization'])
        if (identity === null) throw new LogisticsRequestError(401, 'AUTH_MISSING', LOGISTICS_MESSAGES.authMissing)
        if (!identity.permissions.some((permission) => permission === requiredPermission)) {
            throw new LogisticsRequestError(403, 'AUTH_FORBIDDEN', LOGISTICS_MESSAGES.permissionDenied)
        }
        scope.authMode = 'session'
        scope.uid = identity.uid
        scope.permissions = [...identity.permissions]
        scope.tenantId = identity.tenantId
    }
}

export function createRateGuard(kind: 'read' | 'write' | 'public' | 'callback'): HttpGuard<LogisticsScope> {
    return (_request, scope): void => {
        limiter.take(`${kind}:${scope.uid ?? scope.clientIp ?? 'unknown'}`, 60, kind === 'public' ? 60 : 120)
    }
}

/** 回调验签守卫：校验回调 token 已配置、时间戳偏差不超过 5 分钟且签名匹配（常量时间比较） */
export function createCallbackSignatureGuard(): HttpGuard<LogisticsScope> {
    return (request): void => {
        const token = getConfig().callbackToken
        if (token === null || token.length < CALLBACK_TOKEN_MIN_LENGTH) {
            throw new LogisticsRequestError(503, 'CALLBACK_TOKEN_UNAVAILABLE', '回调验签凭据未配置')
        }
        const signature = request.query['signature'] ?? ''
        const timestamp = request.query['timestamp'] ?? ''
        const nonce = request.query['nonce'] ?? ''
        if (signature.length === 0 || timestamp.length === 0 || nonce.length === 0) {
            throw new LogisticsRequestError(401, 'SIGNATURE_INVALID', '回调签名参数缺失')
        }
        const numeric = Number(timestamp)
        const seconds = Number.isFinite(numeric) && numeric > MILLISECOND_THRESHOLD ? Math.floor(numeric / 1000) : numeric
        const nowSeconds = Math.floor(Date.now() / 1000)
        if (!Number.isFinite(seconds) || Math.abs(nowSeconds - seconds) > CALLBACK_MAX_SKEW_SECONDS) {
            throw new LogisticsRequestError(401, 'SIGNATURE_EXPIRED', '回调时间戳已过期')
        }
        const expected = computeCallbackSignature(token, timestamp, nonce)
        const actualBuffer = Buffer.from(signature.toLowerCase(), 'utf8')
        const expectedBuffer = Buffer.from(expected, 'utf8')
        if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) {
            throw new LogisticsRequestError(401, 'SIGNATURE_INVALID', '回调验签失败')
        }
    }
}

/** 租户解析守卫：单租户站点，固定回填服务端租户，忽略客户端传入的 tenantId */
export function createTenantGuard(): HttpGuard<LogisticsScope> {
    return (_request, scope): void => {
        if (scope.tenantId === null) scope.tenantId = DEFAULT_TENANT_ID
    }
}
