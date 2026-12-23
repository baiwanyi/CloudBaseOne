/**
 * 日志查询守卫：会话鉴权、权限码校验与导出限流。
 * 复用约定：会话解析复用 @cloudbaseone/fn 的 createSessionAuthStore 与 resolveSessionIdentity，
 * 限流复用 runtime 的 createRateLimiter。
 * 关键约束：GET 查询同样要求 x-csrf-token 与 log:read 权限；导出限流按服务端可信 IP 计数，存储故障与超频错误分离。
 */
import { createRateLimiter, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { CSRF_HEADER_NAME, createSessionAuthStore, resolveSessionIdentity, type SessionAuthStore } from '@cloudbaseone/fn'
import type { SystemScope } from './context'
import { getConfig } from '../lib/config'
import { LOG_QUERY_LIMITS } from '../lib/constants'
import { SystemRequestError } from '../lib/response'

const exportLimiter = createRateLimiter({
    limited: (retryAfterSeconds: number): Error => new SystemRequestError(
        429, 'RATE_LIMITED', `导出过于频繁，请 ${retryAfterSeconds} 秒后重试`,
    ),
})

export function createAuthGuard(
    requiredPermission: string,
    store: SessionAuthStore = createSessionAuthStore(getConfig),
): HttpGuard<SystemScope> {
    return async (request, scope): Promise<void> => {
        const identity = await resolveSessionIdentity(
            store,
            getConfig().csrfSecret,
            request.headers['cookie'],
            request.headers[CSRF_HEADER_NAME],
            Date.now(),
        )
        if (identity === null) throw new SystemRequestError(401, 'AUTH_INVALID', '会话无效或已过期')
        if (!identity.permissions.includes(requiredPermission)) {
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
