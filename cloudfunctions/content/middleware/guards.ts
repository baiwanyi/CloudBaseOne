/**
 * 内容守卫：来源白名单、JSON 内容类型、会话权限、限流与租户解析。
 * 复用约定：限流令牌桶与 Bearer 解析取自 runtime/middleware，与 options 同构。
 * 关键约束：管理面必须会话鉴权且具备权限码；公开面仅限流；租户由 body 解析后回填。
 */
import { createRateLimiter, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { FIXED_TENANT_ID, UPLOAD_RATE_LIMIT } from '@packages/contracts'
import { isCidrAllowed } from '@packages/fn'
import type { SessionAuthStore } from '../lib/session-auth'
import type { ContentScope } from './context'
import { getConfig } from '../lib/config'
import { ContentRequestError, CONTENT_MESSAGES } from '../lib/response'
import { CSRF_HEADER_NAME, resolveSessionIdentity } from '../lib/session-auth'

const limiter = createRateLimiter({
    limited: (): Error => new ContentRequestError(429, 'RATE_LIMITED', CONTENT_MESSAGES.rateLimited),
})
const uploadLimiter = createRateLimiter({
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
export function createSessionGuard(requiredPermission: string, store: SessionAuthStore): HttpGuard<ContentScope> {
    return async (request, scope): Promise<void> => {
        const config = getConfig()
        const identity = await resolveSessionIdentity(
            store,
            config.csrfSecret,
            request.headers['cookie'],
            request.headers[CSRF_HEADER_NAME],
            Date.now(),
        )
        if (identity === null) throw new ContentRequestError(401, 'AUTH_MISSING', CONTENT_MESSAGES.authMissing)
        if (!identity.permissions.includes(requiredPermission)) {
            throw new ContentRequestError(403, 'AUTH_FORBIDDEN', CONTENT_MESSAGES.permissionDenied)
        }
        scope.authMode = 'session'
        scope.uid = identity.uid
        scope.permissions = identity.permissions
    }
}

export function createRateGuard(kind: 'public' | 'admin'): HttpGuard<ContentScope> {
    return (_request, scope): void => {
        limiter.take(`${kind}:${scope.uid ?? scope.clientIp ?? 'unknown'}`, 60, 120)
    }
}

/** 上传专属配额：按 UID（无会话时按 IP）限制 presign/confirm 调用频次 */
export function createUploadRateGuard(): HttpGuard<ContentScope> {
    return (_request, scope): void => {
        uploadLimiter.take(
            `upload:${scope.uid ?? scope.clientIp ?? 'unknown'}`,
            UPLOAD_RATE_LIMIT.windowSeconds,
            UPLOAD_RATE_LIMIT.requests,
        )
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
        scope.tenantId = FIXED_TENANT_ID
    }
}
