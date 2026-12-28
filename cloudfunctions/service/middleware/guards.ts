/**
 * 服务守卫：来源白名单、JSON 内容类型、限流、会话权限与租户解析。
 * 复用约定：限流令牌桶与 Bearer 解析取自 runtime/middleware，身份解析复用 @packages/fn。
 * 关键约束：管理接口必须会话鉴权且具备 file:manage；租户由身份推导，缺省取默认租户。
 */
import { createRateLimiter, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { DEFAULT_TENANT_ID, PermissionCode } from '@packages/contracts'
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

/** 会话权限守卫：校验 Bearer 身份与 file:manage 权限码，回填 uid、权限与租户 */
export function createSessionGuard(): HttpGuard<ServiceScope> {
    return async (request, scope): Promise<void> => {
        const identity = await resolveTenantSession(request.headers['authorization'])
        if (identity === null) throw new ServiceRequestError(401, 'AUTH_MISSING', SERVICE_MESSAGES.authMissing)
        if (!identity.permissions.includes(PermissionCode.FILE_MANAGE)) {
            throw new ServiceRequestError(403, 'AUTH_FORBIDDEN', SERVICE_MESSAGES.permissionDenied)
        }
        scope.authMode = 'session'
        scope.uid = identity.uid
        scope.permissions = [...identity.permissions]
        scope.tenantId = identity.tenantId
    }
}

export function createRateGuard(kind: 'read' | 'write' | 'public'): HttpGuard<ServiceScope> {
    return (_request, scope): void => {
        limiter.take(`${kind}:${scope.uid ?? scope.clientIp ?? 'unknown'}`, 60, kind === 'public' ? 60 : 120)
    }
}

/** 上传专用配额：按 IP 限制 100 次/分钟（覆盖直传凭证与登记） */
export function createUploadRateGuard(): HttpGuard<ServiceScope> {
    return (request): void => {
        limiter.take(`upload:${request.clientIp ?? 'unknown'}`, 60, 100)
    }
}

/** 租户解析守卫：公开签名端点回填默认租户，管理端点保留会话推导的租户 */
export function createTenantGuard(): HttpGuard<ServiceScope> {
    return (_request, scope): void => {
        if (scope.tenantId === null) scope.tenantId = DEFAULT_TENANT_ID
    }
}
