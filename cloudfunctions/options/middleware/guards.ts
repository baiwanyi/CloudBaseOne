/**
 * 系统配置守卫：来源白名单、管理 Bearer、JSON 内容类型、限流与租户解析。
 * 复用约定：管理密钥校验委托 lib/config（常量时间），令牌桶与 Bearer 解析取自 runtime/middleware；
 * 沿用 wechat 管理面「来源 → 密钥 → 限流」顺序。
 * 关键约束：管理面必须鉴权，公开面仅限流；租户由请求参数解析后回填，未解析时 handler 拒绝。
 */
import { createRateLimiter, extractBearerToken, sha256Hex, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import { createTenantIdentityResolver, isCidrAllowed, type TenantIdentity } from '@packages/fn'
import type { OptionsScope } from './context'
import { getConfig, isAdminKeyValid } from '../lib/config'
import { OPTION_MESSAGES } from '../lib/messages'
import { OptionsRequestError } from '../lib/response'

const limiter = createRateLimiter({
    limited: (retryAfterSeconds: number): Error =>
        new OptionsRequestError(429, 'RATE_LIMITED', OPTION_MESSAGES.rateLimited, true, retryAfterSeconds),
})

export function createCidrGuard(): HttpGuard<OptionsScope> {
    return (_request, scope): void => {
        if (!isCidrAllowed(scope.clientIp, getConfig().allowedCidrs)) {
            throw new OptionsRequestError(403, 'AUTH_FORBIDDEN', OPTION_MESSAGES.sourceForbidden)
        }
    }
}

/**
 * 管理面守卫：Bearer 命中管理密钥走服务端调用，否则按 CloudBase Auth Bearer 解析租户身份并校验权限码。
 * 身份解析失败 401、权限不足 403；租户 ID 由身份推导，不再读取 Cookie/CSRF。
 */
let tenantResolver: ((authorization: string | undefined) => Promise<TenantIdentity | null>) | null = null

/** 懒加载租户身份解析器：Bearer → 网关核验 → tenant_auth_resolve */
function resolveTenantSession(authorization: string | undefined): Promise<TenantIdentity | null> {
    if (tenantResolver === null) tenantResolver = createTenantIdentityResolver(getConfig())
    return tenantResolver(authorization)
}

export function createAdminGuard(
    requiredPermission?: string,
    resolveIdentity: (authorization: string | undefined) => Promise<TenantIdentity | null> = resolveTenantSession,
): HttpGuard<OptionsScope> {
    return async (request, scope): Promise<void> => {
        const bearer = extractBearerToken(request.headers['authorization'] ?? '')
        if (bearer !== null && isAdminKeyValid(bearer)) {
            scope.authMode = 'admin'
            scope.keyId = sha256Hex(bearer).slice(0, 8)
            return
        }
        const identity = await resolveIdentity(request.headers['authorization'])
        if (identity === null) throw new OptionsRequestError(401, 'AUTH_INVALID', OPTION_MESSAGES.authInvalid)
        if (
            requiredPermission !== undefined
            && !identity.permissions.some((permission) => permission === requiredPermission)
        ) {
            throw new OptionsRequestError(403, 'AUTH_FORBIDDEN', OPTION_MESSAGES.permissionDenied)
        }
        scope.authMode = 'session'
        scope.sessionUid = identity.uid
        scope.tenantId = identity.tenantId
        scope.keyId = sha256Hex(identity.uid).slice(0, 8)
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

/** 租户解析守卫：单租户站点，固定回填服务端租户，忽略客户端传入的 tenantId */
export function createTenantGuard(): HttpGuard<OptionsScope> {
    return (_request, scope): void => {
        if (scope.tenantId === null) scope.tenantId = DEFAULT_TENANT_ID
    }
}
