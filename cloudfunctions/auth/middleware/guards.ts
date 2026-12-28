/**
 * 认证函数全局守卫：来源 CIDR 白名单与按 IP 的基础限流。
 * 复用约定：限流原语与守卫链取自 runtime/middleware，来源判定复用 @packages/fn 的 isCidrAllowed。
 * 关键约束：未配置白名单时放行；超频返回 429 RATE_LIMITED，来源不在白名单返回 403 AUTH_FORBIDDEN，均与 V4 包络一致。
 */
import { createRateLimiter, type HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { isCidrAllowed } from '@packages/fn'
import type { AuthFunctionConfig } from '../lib/config'
import type { AuthScope } from './context'
import { AuthRequestError } from '../lib/response'

const limiter = createRateLimiter({
    limited: (retryAfterSeconds: number): Error =>
        new AuthRequestError(429, 'RATE_LIMITED', `请求过于频繁，请 ${retryAfterSeconds} 秒后重试`),
})

/** 来源白名单守卫：无规则放行，有规则时按可信 IP 校验 */
export function createCidrGuard(allowedCidrs: readonly string[] | null): HttpGuard<AuthScope> {
    return (request): void => {
        if (!isCidrAllowed(request.clientIp ?? null, allowedCidrs)) {
            throw new AuthRequestError(403, 'AUTH_FORBIDDEN', '来源不在白名单')
        }
    }
}

/** 基础限流守卫：按可信 IP 每分钟 120 次，覆盖全部认证端点 */
export function createRateGuard(): HttpGuard<AuthScope> {
    return (_request, scope): void => {
        limiter.take(`auth:${scope.clientIp ?? 'unknown'}`, 60, 120)
    }
}

const tokenLimiter = createRateLimiter({
    limited: (retryAfterSeconds: number): Error =>
        new AuthRequestError(429, 'RATE_LIMITED', `请求过于频繁，请 ${retryAfterSeconds} 秒后重试`),
})

/** 应用令牌签发专用限流：按可信 IP 每分钟 10 次 */
export function createTokenRateGuard(): HttpGuard<AuthScope> {
    return (_request, scope): void => {
        tokenLimiter.take(`auth:token:${scope.clientIp ?? 'unknown'}`, 60, 10)
    }
}

/** 构造认证函数全局守卫链 */
export function createAuthGuards(config: AuthFunctionConfig): readonly HttpGuard<AuthScope>[] {
    return [createCidrGuard(config.allowedCidrs), createRateGuard()]
}
