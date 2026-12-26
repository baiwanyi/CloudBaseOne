/**
 * 会员守卫：来源白名单、JSON 内容类型、Bearer 会话权限、内部密钥、限流与租户解析。
 * 复用约定：令牌桶与 Bearer 解析取自 runtime/middleware，身份解析委托 @packages/fn；
 * 与 options 同一「来源 → 密钥/会话 → 限流」约定。
 * 关键约束：管理面必须会话鉴权并具备权限码；内部账本写入必须内部管理密钥；租户由固定单租户回填。
 */
import { createRateLimiter, extractBearerToken, sha256Hex, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import { createTenantIdentityResolver, isCidrAllowed, type TenantIdentity } from '@packages/fn'
import type { MemberScope } from './context'
import { getConfig, isAdminKeyValid } from '../lib/config'
import { MEMBER_MESSAGES, MemberRequestError } from '../lib/response'

let tenantResolver: ((authorization: string | undefined) => Promise<TenantIdentity | null>) | null = null

/** 懒加载租户身份解析器：Bearer → 网关核验 → tenant_auth_resolve */
function resolveTenantSession(authorization: string | undefined): Promise<TenantIdentity | null> {
    if (tenantResolver === null) tenantResolver = createTenantIdentityResolver(getConfig())
    return tenantResolver(authorization)
}

const limiter = createRateLimiter({
    limited: (): Error => new MemberRequestError(429, 'RATE_LIMITED', MEMBER_MESSAGES.rateLimited),
})

export function createCidrGuard(): HttpGuard<MemberScope> {
    return (request): void => {
        const rules = getConfig().allowedCidrs
        if (!isCidrAllowed(request.clientIp ?? null, rules)) {
            throw new MemberRequestError(403, 'AUTH_FORBIDDEN', MEMBER_MESSAGES.sourceForbidden)
        }
    }
}

export function createJsonGuard(): HttpGuard<MemberScope> {
    return (request): void => {
        const contentType = request.headers['content-type'] ?? ''
        if (!contentType.toLowerCase().includes('application/json')) {
            throw new MemberRequestError(415, 'CONTENT_TYPE_INVALID', MEMBER_MESSAGES.contentTypeInvalid)
        }
    }
}

/** 会话权限守卫：校验 Bearer 身份与权限码，回填 uid、权限集合与租户 */
export function createSessionGuard(requiredPermission: string): HttpGuard<MemberScope> {
    return async (request, scope): Promise<void> => {
        const identity = await resolveTenantSession(request.headers['authorization'])
        if (identity === null) throw new MemberRequestError(401, 'AUTH_MISSING', MEMBER_MESSAGES.authMissing)
        if (!identity.permissions.some((permission) => permission === requiredPermission)) {
            throw new MemberRequestError(403, 'AUTH_FORBIDDEN', MEMBER_MESSAGES.permissionDenied)
        }
        scope.authMode = 'session'
        scope.uid = identity.uid
        scope.operator = identity.uid
        scope.permissions = [...identity.permissions]
        scope.tenantId = identity.tenantId
    }
}

/** 内部守卫：仅接受内部管理密钥 Bearer，操作人记为 internal:<keyId> */
export function createInternalGuard(): HttpGuard<MemberScope> {
    return (request, scope): void => {
        const token = extractBearerToken(request.headers['authorization'] ?? '')
        if (token === null) throw new MemberRequestError(401, 'AUTH_MISSING', MEMBER_MESSAGES.authMissing)
        if (!isAdminKeyValid(token)) throw new MemberRequestError(401, 'AUTH_INVALID', MEMBER_MESSAGES.authInvalid)
        scope.authMode = 'internal'
        scope.operator = `internal:${sha256Hex(token).slice(0, 8)}`
    }
}

export function createRateGuard(kind: 'read' | 'write' | 'internal'): HttpGuard<MemberScope> {
    return (_request, scope): void => {
        limiter.take(`${kind}:${scope.uid ?? scope.operator ?? scope.clientIp ?? 'unknown'}`, 60, 120)
    }
}

/** 租户解析守卫：单租户站点，固定回填服务端租户，忽略客户端传入的 tenantId */
export function createTenantGuard(): HttpGuard<MemberScope> {
    return (_request, scope): void => {
        if (scope.tenantId === null) scope.tenantId = DEFAULT_TENANT_ID
    }
}
