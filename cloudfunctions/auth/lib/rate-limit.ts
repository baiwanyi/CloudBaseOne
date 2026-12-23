/**
 * 分布式滑动窗口限流：内存快通道复用框架 TTL 缓存，精确计数由 AuthStore 原子自增。
 * 复用约定：内存缓存与持久化存储均经参数注入，本模块只做窗口判定与拒绝缓存。
 * 关键约束：计数自增经条件更新保证并发不低估；存储异常 fail-closed 仅延续已有放行缓存。
 */
import { createTtlCache } from 'cloudfunctionone/runtime/middleware'
import { normalizeScopeKey } from './lockout'
import type { AuthStore, RateWindowDoc } from './store'

/** 限流判定结果 */
export interface RateLimitDecision {
    readonly allowed: boolean
    readonly retryAfterSeconds: number
    /** 存储读写异常导致拒绝时为 true，用于区分真实超限与服务不可用 */
    readonly storageError?: boolean
}

/** 内存快通道有效期：1 秒内同键复用放行判定 */
const MEMORY_TTL_MS = 1000
/** 内存快通道容量上限：防随机键撑爆实例内存 */
const MEMORY_MAX_ENTRIES = 500

/** 基于窗口文档集合判定是否放行（纯逻辑，不含缓存与存储） */
export function decideRateLimit(
    docs: readonly RateWindowDoc[],
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number,
): RateLimitDecision {
    const latest = docs.reduce<RateWindowDoc | null>((current, doc) => {
        if (doc.key !== key) return current
        return current === null || doc.windowStart > current.windowStart ? doc : current
    }, null)
    const totalCount = docs.reduce((sum, doc) => sum + (doc.key === key ? doc.count : 0), 0)
    if (latest === null || nowMs - latest.windowStart >= windowMs) {
        return { allowed: true, retryAfterSeconds: 0 }
    }
    if (totalCount < limit) return { allowed: true, retryAfterSeconds: 0 }
    const retryAfterSeconds = Math.max(1, Math.ceil((latest.windowStart + windowMs - nowMs) / 1000))
    return { allowed: false, retryAfterSeconds }
}

/** 限流器接口：消费一次配额并返回判定结果 */
export interface RateLimiter {
    readonly check: (rawKey: string, limit: number, windowMs: number, nowMs: number) => Promise<RateLimitDecision>
}

/** 创建限流器：内存快通道 + 文档库原子计数 */
export function createRateLimiter(store: Pick<AuthStore, 'consumeRateWindow'>): RateLimiter {
    const memory = createTtlCache<boolean>(MEMORY_TTL_MS, { maxEntries: MEMORY_MAX_ENTRIES })

    return {
        /**
         * 消费一次配额：原始维度键先规范化，再由存储原子自增并返回最新窗口文档。
         */
        check: async (rawKey: string, limit: number, windowMs: number, nowMs: number): Promise<RateLimitDecision> => {
            const key = normalizeScopeKey(rawKey)
            const cached = memory.read(key)
            // 仅缓存拒绝结果（超频请求），放行一律回源精确计数，避免阈值被稀释
            if (cached.hit && cached.fresh) return { allowed: false, retryAfterSeconds: 1 }

            try {
                const docs = await store.consumeRateWindow(key, windowMs, nowMs)
                // docs 已包含本次自增，故阈值加一以还原「自增前未超限即放行」的语义
                const decision = decideRateLimit(docs, key, limit + 1, windowMs, nowMs)
                if (!decision.allowed) memory.set(key, true)
                return decision
            } catch (error) {
                const reason = error instanceof Error ? error.message : String(error)
                console.log(`[RateLimit] 维度键 ${key.slice(0, 8)} 存储异常，保守拒绝: ${reason.slice(0, 120)}`)
                return { allowed: false, retryAfterSeconds: 1, storageError: true }
            }
        },
    }
}
