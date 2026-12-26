/**
 * 定时任务作用域与内部守卫：校验来源 IP 与外部调度密钥。
 * 复用约定：公共字段由 createBaseScope 生成，Bearer 提取与限流取自 runtime/middleware。
 * 关键约束：内部密钥常量时间比对，未配置或过短返回 503，不打印密钥。
 */
import { timingSafeEqual } from 'node:crypto'
import { createBaseScope, createRateLimiter, extractBearerToken, sha256Hex } from 'cloudfunctionone/runtime/middleware'
import { isCidrAllowed } from '@packages/fn'
import { getConfig } from './lib/config'
import { JobsError } from './lib/response'
import type { RequestScopeBase, ScopeSeed } from 'cloudfunctionone/runtime/middleware'

const INTERNAL_KEY_MIN_LENGTH = 32

export interface JobsScope extends RequestScopeBase {
    readonly startMono: number
    action: string
    authMode: 'internal'
    operator: string | null
}

const limiter = createRateLimiter({
    limited: (): Error => new Error('RATE_LIMITED'),
})

export function createJobsScope(seed: ScopeSeed): JobsScope {
    return {
        ...createBaseScope(seed),
        startMono: performance.now(),
        action: 'jobs/internal/run',
        authMode: 'internal',
        operator: null,
    }
}

/** 内部调度守卫：CIDR 白名单 → 限流 → 常量时间密钥比对 */
export function internalGuard(request: {
    readonly clientIp: string | null
    readonly headers: Record<string, string>
}, scope: JobsScope): void {
    const config = getConfig()
    if (!isCidrAllowed(request.clientIp ?? null, config.allowedCidrs)) {
        throw new JobsError(403, 'AUTH_FORBIDDEN', '来源不在白名单')
    }
    limiter.take(`internal:${scope.clientIp ?? 'unknown'}`, 60, 10)
    if (config.internalKey === null || config.internalKey.length < INTERNAL_KEY_MIN_LENGTH) {
        throw new JobsError(503, 'INTERNAL_KEY_UNAVAILABLE', '内部调用密钥未配置')
    }
    const token = extractBearerToken(request.headers['authorization'] ?? '')
    if (token === null) throw new JobsError(401, 'AUTH_MISSING', '缺少内部凭据')
    const actual = Buffer.from(token, 'utf8')
    const expected = Buffer.from(config.internalKey, 'utf8')
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        throw new JobsError(401, 'AUTH_INVALID', '内部凭据无效')
    }
    scope.operator = `internal:${sha256Hex(token).slice(0, 8)}`
}
