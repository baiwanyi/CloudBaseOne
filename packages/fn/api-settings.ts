/**
 * 自定义 API 设置装配引擎：校验端点声明、统一限流工厂与开放清单派生。
 * 复用约定：各云函数在冷启动期调用 defineApiSetting/assertApiSettings 校验声明，限流经 createSharedRateLimiter 统一构造。
 * 关键约束：公开端点不得声明权限码，会话端点必须声明权限码；限流档位自检不通过时立即抛错，不静默放行。
 */
import { createRateLimiter } from 'cloudfunctionone/runtime/middleware'
import { API_RATE_PRESETS } from '@packages/contracts'
import type { ApiRateSetting, ApiSetting } from '@packages/contracts'

const PATH_PATTERN = /^\/(?!.*\.\.)[A-Za-z0-9/_:-]{1,200}$/u

/** 校验并原样返回单条 API 设置 */
export function defineApiSetting(setting: ApiSetting): ApiSetting {
    if (!PATH_PATTERN.test(setting.path)) throw new Error(`[api-settings] 端点路径不合法：${setting.path}`)
    if (!['POST', 'GET', 'DELETE'].includes(setting.method)) {
        throw new Error(`[api-settings] 端点方法不合法：${setting.method}`)
    }
    if (setting.auth === 'public' && setting.permission !== undefined) {
        throw new Error(`[api-settings] 公开端点不得声明权限码：${setting.path}`)
    }
    if (setting.auth === 'session' && setting.permission === undefined) {
        throw new Error(`[api-settings] 会话端点必须声明权限码：${setting.path}`)
    }
    if (setting.isOpen === true && setting.auth !== 'public') {
        throw new Error(`[api-settings] 仅公开端点可纳入开放清单：${setting.path}`)
    }
    if (setting.rateLimit !== undefined) {
        assertRateSetting(setting.rateLimit, setting.path)
    }
    return setting
}

/** 校验限流参数为正安全整数 */
function assertRateSetting(rate: ApiRateSetting, path: string): void {
    if (!Number.isSafeInteger(rate.points) || rate.points < 1 || !Number.isSafeInteger(rate.durationSeconds) || rate.durationSeconds < 1) {
        throw new Error(`[api-settings] 限流参数不合法：${path}`)
    }
}

/** 全量校验声明集合：唯一性与限流档位自检 */
export function assertApiSettings(settings: readonly ApiSetting[]): readonly ApiSetting[] {
    const seen = new Set<string>()
    for (const setting of settings) {
        defineApiSetting(setting)
        const key = `${setting.group}:${setting.method}:${setting.path}`
        if (seen.has(key)) throw new Error(`[api-settings] 端点声明重复：${key}`)
        seen.add(key)
    }
    if (API_RATE_PRESETS.public.points <= API_RATE_PRESETS.token.points) {
        throw new Error('[api-settings] 公开档位限流必须严于令牌签发档位')
    }
    if (API_RATE_PRESETS.read.points < API_RATE_PRESETS.write.points) {
        throw new Error('[api-settings] 读档位限流不得严于写档位')
    }
    return settings
}

/** 统一限流工厂：按档位消费令牌，错误由调用方注入以对齐各云函数 V4 包络 */
export interface SharedRateLimiter {
    readonly take: (key: string, rate: ApiRateSetting) => void
    readonly reset: () => void
}

export function createSharedRateLimiter(limited: (retryAfterSeconds: number) => Error): SharedRateLimiter {
    const limiter = createRateLimiter({ limited })
    return {
        take: (key, rate): void => limiter.take(key, rate.durationSeconds, rate.points),
        reset: (): void => limiter.reset(),
    }
}

/** 按端点解析生效限流档位 */
export function resolveApiRate(setting: ApiSetting): ApiRateSetting {
    return setting.rateLimit ?? API_RATE_PRESETS[setting.rateKind]
}
