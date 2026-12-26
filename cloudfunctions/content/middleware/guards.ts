/**
 * 内容守卫：来源白名单、JSON 内容类型、会话权限、限流与租户解析。
 * 复用约定：限流令牌桶与 Bearer 解析取自 runtime/middleware，与 options 同构。
 * 关键约束：管理面必须会话鉴权且具备权限码；公开面仅限流；租户由 body 解析后回填。
 */
import { createRateLimiter, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import { createTenantIdentityResolver, isCidrAllowed, type TenantIdentity } from '@packages/fn'
import type { ContentScope } from './context'
import { getConfig } from '../lib/config'
import { ContentRequestError, CONTENT_MESSAGES } from '../lib/response'

let tenantResolver: ((authorization: string | undefined) => Promise<TenantIdentity | null>) | null = null

/** 懒加载租户身份解析器：Bearer → 网关核验 → tenant_auth_resolve */
function resolveTenantSession(authorization: string | undefined): Promise<TenantIdentity | null> {
    if (tenantResolver === null) tenantResolver = createTenantIdentityResolver(getConfig())
    return tenantResolver(authorization)
}

const limiter = createRateLimiter({
    limited: (): Error => new ContentRequestError(429, 'RATE_LIMITED', CONTENT_MESSAGES.rateLimited),
})

export function createCidrGuard(): HttpGuard<ContentScope> {
    return (request): void => {
        const rules = getConfig().allowedCidrs
        if (!isCidrAllowed(request.clientIp ?? null, rules)) {
            throw new ContentRequestError(403, 'AUTH_FORBIDDEN', CONTENT_MESSAGES.sourceForbidden)
        }
    }
}

export function createJsonGuard(): HttpGuard<ContentScope> {
    return (request): void => {
        const contentType = request.headers['content-type'] ?? ''
        if (!contentType.toLowerCase().includes('application/json')) {
            throw new ContentRequestError(415, 'CONTENT_TYPE_INVALID', CONTENT_MESSAGES.contentTypeInvalid)
        }
    }
}

/** 会话权限守卫：校验 wbo_sid + CSRF + 权限码，回填 uid 与权限集合 */
export function createSessionGuard(requiredPermission: string): HttpGuard<ContentScope> {
    return async (request, scope): Promise<void> => {
        const identity = await resolveTenantSession(request.headers['authorization'])
        if (identity === null) throw new ContentRequestError(401, 'AUTH_MISSING', CONTENT_MESSAGES.authMissing)
        if (!identity.permissions.some((permission) => permission === requiredPermission)) {
            throw new ContentRequestError(403, 'AUTH_FORBIDDEN', CONTENT_MESSAGES.permissionDenied)
        }
        scope.authMode = 'session'
        scope.uid = identity.uid
        scope.permissions = [...identity.permissions]
        scope.tenantId = identity.tenantId
    }
}

export function createRateGuard(kind: 'public' | 'admin'): HttpGuard<ContentScope> {
    return (_request, scope): void => {
        limiter.take(`${kind}:${scope.uid ?? scope.clientIp ?? 'unknown'}`, 60, 120)
    }
}

/** 服务间令牌守卫：用于静态站点下架回调，令牌未配置时拒绝 */
export function createInternalGuard(): HttpGuard<ContentScope> {
    return (request, scope): void => {
        const expected = getConfig().siteInternalToken
        const received = request.headers['x-site-internal-token'] ?? ''
        if (expected === null || expected.length === 0 || received.length !== expected.length) {
            throw new ContentRequestError(401, 'AUTH_MISSING', CONTENT_MESSAGES.authMissing)
        }
        let diff = 0
        for (let index = 0; index < expected.length; index += 1) {
            diff |= expected.charCodeAt(index) ^ received.charCodeAt(index)
        }
        if (diff !== 0) throw new ContentRequestError(401, 'AUTH_MISSING', CONTENT_MESSAGES.authMissing)
        scope.authMode = 'internal'
        scope.uid = 'content-service'
    }
}

/** 租户解析守卫：单租户站点，固定回填服务端租户，忽略客户端传入的 tenantId */
export function createTenantGuard(): HttpGuard<ContentScope> {
    return (_request, scope): void => {
        if (scope.tenantId === null) scope.tenantId = DEFAULT_TENANT_ID
    }
}
