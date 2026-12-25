/**
 * 商品守卫：来源白名单、JSON 内容类型、会话权限、限流与租户解析。
 * 复用约定：限流令牌桶与 Bearer 解析取自 runtime/middleware，与 content/options 同构。
 * 关键约束：全部商品接口为管理面，必须会话鉴权且具备权限码；租户由固定单租户回填。
 */
import { createRateLimiter, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { FIXED_TENANT_ID } from '@packages/contracts'
import { isCidrAllowed } from '@packages/fn'
import type { SessionAuthStore } from '../lib/session-auth'
import type { ProductScope } from './context'
import { getConfig } from '../lib/config'
import { ProductRequestError, PRODUCT_MESSAGES } from '../lib/response'
import { CSRF_HEADER_NAME, resolveSessionIdentity } from '../lib/session-auth'

const limiter = createRateLimiter({
    limited: (): Error => new ProductRequestError(429, 'RATE_LIMITED', PRODUCT_MESSAGES.rateLimited),
})

export function createCidrGuard(): HttpGuard<ProductScope> {
    return (request): void => {
        const rules = getConfig().allowedCidrs
        if (!isCidrAllowed(request.clientIp ?? null, rules)) {
            throw new ProductRequestError(403, 'AUTH_FORBIDDEN', PRODUCT_MESSAGES.sourceForbidden)
        }
    }
}

export function createJsonGuard(): HttpGuard<ProductScope> {
    return (request): void => {
        const contentType = request.headers['content-type'] ?? ''
        if (!contentType.toLowerCase().includes('application/json')) {
            throw new ProductRequestError(415, 'CONTENT_TYPE_INVALID', PRODUCT_MESSAGES.contentTypeInvalid)
        }
    }
}

/** 会话权限守卫：校验 wbo_sid + CSRF + 权限码，回填 uid 与权限集合 */
export function createSessionGuard(requiredPermission: string, store: SessionAuthStore): HttpGuard<ProductScope> {
    return async (request, scope): Promise<void> => {
        const config = getConfig()
        const identity = await resolveSessionIdentity(
            store,
            config.csrfSecret,
            request.headers['cookie'],
            request.headers[CSRF_HEADER_NAME],
            Date.now(),
        )
        if (identity === null) throw new ProductRequestError(401, 'AUTH_MISSING', PRODUCT_MESSAGES.authMissing)
        if (!identity.permissions.includes(requiredPermission)) {
            throw new ProductRequestError(403, 'AUTH_FORBIDDEN', PRODUCT_MESSAGES.permissionDenied)
        }
        scope.authMode = 'session'
        scope.uid = identity.uid
        scope.permissions = identity.permissions
    }
}

export function createRateGuard(kind: 'read' | 'write' | 'public'): HttpGuard<ProductScope> {
    return (_request, scope): void => {
        limiter.take(`${kind}:${scope.uid ?? scope.clientIp ?? 'unknown'}`, 60, kind === 'public' ? 60 : 120)
    }
}

/** 租户解析守卫：单租户站点，固定回填服务端租户，忽略客户端传入的 tenantId */
export function createTenantGuard(): HttpGuard<ProductScope> {
    return (_request, scope): void => {
        scope.tenantId = FIXED_TENANT_ID
    }
}
