/**
 * 支付体系守卫：来源白名单、JSON 内容类型、会话权限、限流与租户解析。
 * 复用约定：限流令牌桶与 Bearer 解析取自 runtime/middleware，与 content/options 同构。
 * 关键约束：全部商品接口为管理面，必须会话鉴权且具备权限码；租户由固定单租户回填。
 */
import { createRateLimiter, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import { createTenantIdentityResolver, isCidrAllowed, type TenantIdentity } from '@packages/fn'
import type { PaymentScope } from './context'
import { getConfig } from '../lib/config'
import { PaymentRequestError, PAYMENT_MESSAGES } from '../lib/response'

let tenantResolver: ((authorization: string | undefined) => Promise<TenantIdentity | null>) | null = null

/** 懒加载租户身份解析器：Bearer → 网关核验 → tenant_auth_resolve */
function resolveTenantSession(authorization: string | undefined): Promise<TenantIdentity | null> {
    if (tenantResolver === null) tenantResolver = createTenantIdentityResolver(getConfig())
    return tenantResolver(authorization)
}

const limiter = createRateLimiter({
    limited: (): Error => new PaymentRequestError(429, 'RATE_LIMITED', PAYMENT_MESSAGES.rateLimited),
})

export function createCidrGuard(): HttpGuard<PaymentScope> {
    return (request): void => {
        const rules = getConfig().allowedCidrs
        if (!isCidrAllowed(request.clientIp ?? null, rules)) {
            throw new PaymentRequestError(403, 'AUTH_FORBIDDEN', PAYMENT_MESSAGES.sourceForbidden)
        }
    }
}

export function createJsonGuard(): HttpGuard<PaymentScope> {
    return (request): void => {
        const contentType = request.headers['content-type'] ?? ''
        if (!contentType.toLowerCase().includes('application/json')) {
            throw new PaymentRequestError(415, 'CONTENT_TYPE_INVALID', PAYMENT_MESSAGES.contentTypeInvalid)
        }
    }
}

/** 会话权限守卫：校验 wbo_sid + CSRF + 权限码，回填 uid 与权限集合 */
export function createSessionGuard(requiredPermission: string): HttpGuard<PaymentScope> {
    return async (request, scope): Promise<void> => {
        const identity = await resolveTenantSession(request.headers['authorization'])
        if (identity === null) throw new PaymentRequestError(401, 'AUTH_MISSING', PAYMENT_MESSAGES.authMissing)
        if (!identity.permissions.some((permission) => permission === requiredPermission)) {
            throw new PaymentRequestError(403, 'AUTH_FORBIDDEN', PAYMENT_MESSAGES.permissionDenied)
        }
        scope.authMode = 'session'
        scope.uid = identity.uid
        scope.permissions = [...identity.permissions]
        scope.tenantId = identity.tenantId
    }
}

export function createRateGuard(kind: 'read' | 'write' | 'public'): HttpGuard<PaymentScope> {
    return (_request, scope): void => {
        limiter.take(`${kind}:${scope.uid ?? scope.clientIp ?? 'unknown'}`, 60, kind === 'public' ? 60 : 120)
    }
}

/** 租户解析守卫：单租户站点，固定回填服务端租户，忽略客户端传入的 tenantId */
export function createTenantGuard(): HttpGuard<PaymentScope> {
    return (_request, scope): void => {
        if (scope.tenantId === null) scope.tenantId = DEFAULT_TENANT_ID
    }
}
