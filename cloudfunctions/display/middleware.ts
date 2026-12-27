/**
 * 外向屏轮播守卫：来源白名单、JSON 内容类型、会话权限、限流与租户解析。
 * 复用约定：限流令牌桶与 Bearer 解析取自 runtime/middleware，身份解析复用 @packages/fn。
 * 关键约束：管理接口必须会话鉴权且具备内容权限码；公开接口仅限流与固定单租户；租户由服务端回填。
 */
import {
    createBaseScope,
    createRateLimiter,
    type HttpGuard,
    type RequestScopeBase,
    type ScopeSeed,
} from 'cloudfunctionone/runtime/middleware'
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import { createTenantIdentityResolver, isCidrAllowed, type TenantIdentity } from '@packages/fn'
import { getConfig } from './lib/config'
import { DisplayRequestError, DISPLAY_MESSAGES } from './lib/response'

export type DisplayAuthMode = 'public' | 'session'

export interface DisplayScope extends RequestScopeBase {
    readonly startMono: number
    action: string
    tenantId: number | null
    authMode: DisplayAuthMode
    uid: string | null
    operator: string | null
    permissions: readonly string[]
}

export function createDisplayScope(seed: ScopeSeed): DisplayScope {
    return {
        ...createBaseScope(seed),
        startMono: performance.now(),
        action: 'display/router',
        tenantId: null,
        authMode: 'public',
        uid: null,
        operator: null,
        permissions: [],
    }
}

export function requireTenant(scope: DisplayScope): number {
    if (scope.tenantId === null) throw new Error('TENANT_MISSING')
    return scope.tenantId
}

let tenantResolver: ((authorization: string | undefined) => Promise<TenantIdentity | null>) | null = null

/** 懒加载租户身份解析器：Bearer → 网关核验 → tenant_auth_resolve */
function resolveTenantSession(authorization: string | undefined): Promise<TenantIdentity | null> {
    if (tenantResolver === null) tenantResolver = createTenantIdentityResolver(getConfig())
    return tenantResolver(authorization)
}

const limiter = createRateLimiter({
    limited: (): Error => new DisplayRequestError(429, 'RATE_LIMITED', DISPLAY_MESSAGES.rateLimited),
})

export function createCidrGuard(): HttpGuard<DisplayScope> {
    return (request): void => {
        const rules = getConfig().allowedCidrs
        if (!isCidrAllowed(request.clientIp ?? null, rules)) {
            throw new DisplayRequestError(403, 'AUTH_FORBIDDEN', DISPLAY_MESSAGES.sourceForbidden)
        }
    }
}

export function createJsonGuard(): HttpGuard<DisplayScope> {
    return (request): void => {
        const contentType = request.headers['content-type'] ?? ''
        if (!contentType.toLowerCase().includes('application/json')) {
            throw new DisplayRequestError(415, 'CONTENT_TYPE_INVALID', DISPLAY_MESSAGES.contentTypeInvalid)
        }
    }
}

/** 会话权限守卫：校验 Bearer 身份与权限码，回填 uid、权限与租户 */
export function createSessionGuard(requiredPermission: string): HttpGuard<DisplayScope> {
    return async (request, scope): Promise<void> => {
        const identity = await resolveTenantSession(request.headers['authorization'])
        if (identity === null) throw new DisplayRequestError(401, 'AUTH_MISSING', DISPLAY_MESSAGES.authMissing)
        if (!identity.permissions.some((permission) => permission === requiredPermission)) {
            throw new DisplayRequestError(403, 'AUTH_FORBIDDEN', DISPLAY_MESSAGES.permissionDenied)
        }
        scope.authMode = 'session'
        scope.uid = identity.uid
        scope.operator = identity.uid
        scope.permissions = [...identity.permissions]
        scope.tenantId = identity.tenantId
    }
}

export function createRateGuard(kind: 'read' | 'write'): HttpGuard<DisplayScope> {
    return (request, scope): void => {
        limiter.take(`${kind}:${scope.uid ?? request.clientIp ?? 'unknown'}`, 60, 60)
    }
}

/** 租户解析守卫：单租户站点，固定回填服务端租户，忽略客户端传入的 tenantId */
export function createTenantGuard(): HttpGuard<DisplayScope> {
    return (_request, scope): void => {
        if (scope.tenantId === null) scope.tenantId = DEFAULT_TENANT_ID
    }
}
