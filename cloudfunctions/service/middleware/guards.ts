/**
 * 服务守卫：来源白名单、JSON 内容类型、会话权限、内部调用密钥、限流与租户解析。
 * 复用约定：限流令牌桶与 Bearer 解析取自 runtime/middleware，与 content/options 同构。
 * 关键约束：全部管理接口必须会话鉴权且具备权限码；内部端点使用 SERVICE_INTERNAL_KEY 常量时间比对；租户由固定单租户回填。
 */
import { timingSafeEqual } from 'node:crypto'
import { createRateLimiter, extractBearerToken, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import { createTenantIdentityResolver, isCidrAllowed, type TenantIdentity } from '@packages/fn'
import type { ServiceScope } from './context'
import { getConfig } from '../lib/config'
import { ServiceRequestError, SERVICE_MESSAGES } from '../lib/response'

let tenantResolver: ((authorization: string | undefined) => Promise<TenantIdentity | null>) | null = null

/** 懒加载租户身份解析器：Bearer → 网关核验 → tenant_auth_resolve */
function resolveTenantSession(authorization: string | undefined): Promise<TenantIdentity | null> {
    if (tenantResolver === null) tenantResolver = createTenantIdentityResolver(getConfig())
    return tenantResolver(authorization)
}

const limiter = createRateLimiter({
    limited: (): Error => new ServiceRequestError(429, 'RATE_LIMITED', SERVICE_MESSAGES.rateLimited),
})

export function createCidrGuard(): HttpGuard<ServiceScope> {
    return (request): void => {
        const rules = getConfig().allowedCidrs
        if (!isCidrAllowed(request.clientIp ?? null, rules)) {
            throw new ServiceRequestError(403, 'AUTH_FORBIDDEN', SERVICE_MESSAGES.sourceForbidden)
        }
    }
}

export function createJsonGuard(): HttpGuard<ServiceScope> {
    return (request): void => {
        const contentType = request.headers['content-type'] ?? ''
        if (!contentType.toLowerCase().includes('application/json')) {
            throw new ServiceRequestError(415, 'CONTENT_TYPE_INVALID', SERVICE_MESSAGES.contentTypeInvalid)
        }
    }
}

/** 会话权限守卫：校验 wbo_sid + CSRF + 权限码，回填 uid 与权限集合 */
export function createSessionGuard(requiredPermission: string): HttpGuard<ServiceScope> {
    return async (request, scope): Promise<void> => {
        const identity = await resolveTenantSession(request.headers['authorization'])
        if (identity === null) throw new ServiceRequestError(401, 'AUTH_MISSING', SERVICE_MESSAGES.authMissing)
        if (!identity.permissions.some((permission) => permission === requiredPermission)) {
            throw new ServiceRequestError(403, 'AUTH_FORBIDDEN', SERVICE_MESSAGES.permissionDenied)
        }
        scope.authMode = 'session'
        scope.uid = identity.uid
        scope.permissions = [...identity.permissions]
        scope.tenantId = identity.tenantId
    }
}

export function createRateGuard(kind: 'read' | 'write' | 'public' | 'internal'): HttpGuard<ServiceScope> {
    return (_request, scope): void => {
        limiter.take(`${kind}:${scope.uid ?? scope.clientIp ?? 'unknown'}`, 60, kind === 'public' ? 60 : 120)
    }
}

const INTERNAL_KEY_MIN_LENGTH = 32

/** 内部调用守卫：Bearer 与 SERVICE_INTERNAL_KEY 常量时间比对，密钥未配置或过短返回 503 */
export function createInternalGuard(): HttpGuard<ServiceScope> {
    return (request, scope): void => {
        const expectedKey = getConfig().internalKey
        if (expectedKey === null || expectedKey.length < INTERNAL_KEY_MIN_LENGTH) {
            throw new ServiceRequestError(503, 'INTERNAL_KEY_UNAVAILABLE', '内部调用密钥未配置')
        }
        const token = extractBearerToken(request.headers['authorization'] ?? '')
        if (token === null) throw new ServiceRequestError(401, 'AUTH_MISSING', '缺少内部凭据')
        const actual = Buffer.from(token, 'utf8')
        const expected = Buffer.from(expectedKey, 'utf8')
        if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
            throw new ServiceRequestError(401, 'AUTH_INVALID', '内部凭据无效')
        }
        scope.authMode = 'internal'
    }
}

/** 上传专用配额：按 IP 限制 100 次/分钟（覆盖直传凭证与登记） */
export function createUploadRateGuard(): HttpGuard<ServiceScope> {
    return (request): void => {
        limiter.take(`upload:${request.clientIp ?? 'unknown'}`, 60, 100)
    }
}

/** 租户解析守卫：单租户站点，固定回填服务端租户，忽略客户端传入的 tenantId */
export function createTenantGuard(): HttpGuard<ServiceScope> {
    return (_request, scope): void => {
        if (scope.tenantId === null) scope.tenantId = DEFAULT_TENANT_ID
    }
}
