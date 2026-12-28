/**
 * 日志查询守卫：Bearer 身份鉴权、权限码校验、导出限流与内部任务密钥校验。
 * 复用约定：身份解析复用 @packages/fn 的 createTenantIdentityResolver，限流复用 runtime 的 createRateLimiter。
 * 关键约束：GET 查询同样要求 system:log 权限；导出限流按服务端可信 IP 计数；内部任务密钥缺失时返回 503。
 */
import { timingSafeEqual } from 'node:crypto'
import { createRateLimiter, extractBearerToken, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { createTenantIdentityResolver, type TenantIdentity } from '@packages/fn'
import type { SystemScope } from './context'
import { getConfig } from '../lib/config'
import { LOG_QUERY_LIMITS } from '../lib/constants'
import { SystemRequestError } from '../lib/response'

const exportLimiter = createRateLimiter({
    limited: (retryAfterSeconds: number): Error =>
        new SystemRequestError(429, 'RATE_LIMITED', `导出过于频繁，请 ${retryAfterSeconds} 秒后重试`),
})

const publicLimiter = createRateLimiter({
    limited: (retryAfterSeconds: number): Error =>
        new SystemRequestError(429, 'RATE_LIMITED', `请求过于频繁，请 ${retryAfterSeconds} 秒后重试`),
})

let tenantResolver: ((authorization: string | undefined) => Promise<TenantIdentity | null>) | null = null

/** 懒加载租户身份解析器：Bearer → 网关核验 → tenant_auth_resolve */
function resolveTenantSession(authorization: string | undefined): Promise<TenantIdentity | null> {
    if (tenantResolver === null) tenantResolver = createTenantIdentityResolver(getConfig())
    return tenantResolver(authorization)
}

export function createAuthGuard(
    requiredPermission: string,
    resolveIdentity: (authorization: string | undefined) => Promise<TenantIdentity | null> = resolveTenantSession,
): HttpGuard<SystemScope> {
    return async (request, scope): Promise<void> => {
        const identity = await resolveIdentity(request.headers['authorization'])
        if (identity === null) throw new SystemRequestError(401, 'AUTH_INVALID', '会话无效或已过期')
        if (!identity.permissions.some((permission) => permission === requiredPermission)) {
            throw new SystemRequestError(403, 'AUTH_FORBIDDEN', '权限不足')
        }
        scope.uid = identity.uid
    }
}

export function createExportRateGuard(): HttpGuard<SystemScope> {
    return (_request, scope): void => {
        exportLimiter.take(
            `log:export:${scope.clientIp ?? 'unknown'}`,
            LOG_QUERY_LIMITS.exportRateQps,
            LOG_QUERY_LIMITS.exportRateBurst,
        )
    }
}

/** 公开只读端点限流：按可信 IP 每分钟 60 次 */
export function createPublicRateGuard(): HttpGuard<SystemScope> {
    return (_request, scope): void => {
        publicLimiter.take(`public:${scope.clientIp ?? 'unknown'}`, 60, 60)
    }
}

const OPS_KEY_MIN_LENGTH = 32

/** 内部运维任务守卫：Bearer 与 SYSTEM_OPS_KEY 常量时间比对，密钥未配置或过短返回 503 */
export function createOpsInternalGuard(): HttpGuard<SystemScope> {
    return (request, scope): void => {
        const expectedKey = getConfig().opsKey
        if (expectedKey === null || expectedKey.length < OPS_KEY_MIN_LENGTH) {
            throw new SystemRequestError(503, 'OPS_KEY_UNAVAILABLE', '内部任务密钥未配置')
        }
        const token = extractBearerToken(request.headers['authorization'] ?? '')
        if (token === null) throw new SystemRequestError(401, 'AUTH_INVALID', '缺少内部凭据')
        const actual = Buffer.from(token, 'utf8')
        const expected = Buffer.from(expectedKey, 'utf8')
        if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
            throw new SystemRequestError(401, 'AUTH_INVALID', '内部凭据无效')
        }
        scope.uid = 'system'
    }
}
