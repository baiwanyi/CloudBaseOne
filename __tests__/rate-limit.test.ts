/**
 * 限流逻辑测试：覆盖窗口判定、同键多文档聚合、内存快通道与存储异常 fail-closed。
 * 复用约定：注入内存 AuthStore 与假限流器，纯逻辑测试不连库、不启 HTTP 服务。
 * 关键约束：并发残留文档不得低估计数；存储异常且无有效放行缓存时必须拒绝。
 */
import { describe, expect, it } from 'vitest'
import { normalizeScopeKey } from '../cloudfunctions/auth/lib/lockout'
import { createRateLimiter, decideRateLimit } from '../cloudfunctions/auth/lib/rate-limit'
import { createMemoryStore, type AuthStore, type RateWindowDoc } from '../cloudfunctions/auth/lib/store'

const WINDOW_MS = 60_000

describe('decideRateLimit', () => {
    it('无窗口文档时放行', () => {
        expect(decideRateLimit([], 'key-1', 3, WINDOW_MS, 1000)).toEqual({ allowed: true, retryAfterSeconds: 0 })
    })

    it('窗口已过期时放行', () => {
        const docs: RateWindowDoc[] = [{ id: 'key-1', key: 'key-1', count: 5, windowStart: 1000, windowMs: WINDOW_MS }]
        expect(decideRateLimit(docs, 'key-1', 3, WINDOW_MS, 1000 + WINDOW_MS).allowed).toBe(true)
    })

    it('窗口内计数未达阈值放行', () => {
        const docs: RateWindowDoc[] = [{ id: 'key-1', key: 'key-1', count: 2, windowStart: 1000, windowMs: WINDOW_MS }]
        expect(decideRateLimit(docs, 'key-1', 3, WINDOW_MS, 2000).allowed).toBe(true)
    })

    it('窗口内聚合多文档达到阈值时拒绝', () => {
        const docs: RateWindowDoc[] = [
            { id: 'a', key: 'key-1', count: 2, windowStart: 1000, windowMs: WINDOW_MS },
            { id: 'b', key: 'key-1', count: 1, windowStart: 1500, windowMs: WINDOW_MS },
        ]
        const decision = decideRateLimit(docs, 'key-1', 3, WINDOW_MS, 2000)
        expect(decision.allowed).toBe(false)
        expect(decision.retryAfterSeconds).toBeGreaterThanOrEqual(1)
    })

    it('统计时忽略其他维度键的文档', () => {
        const docs: RateWindowDoc[] = [
            { id: 'a', key: 'key-1', count: 1, windowStart: 1000, windowMs: WINDOW_MS },
            { id: 'b', key: 'key-2', count: 99, windowStart: 1000, windowMs: WINDOW_MS },
        ]
        expect(decideRateLimit(docs, 'key-1', 3, WINDOW_MS, 2000).allowed).toBe(true)
    })
})

describe('createRateLimiter', () => {
    it('规范化维度键为无损摘要', async () => {
        const store = createMemoryStore()
        const limiter = createRateLimiter(store)
        await limiter.check('auth:login:1.2.3.4', 3, WINDOW_MS, 1000)
        const docs = await store.listRateWindows(normalizeScopeKey('auth:login:1.2.3.4'))
        expect(docs).toHaveLength(1)
    })

    it('窗口内超过阈值拒绝并给出重试秒数', async () => {
        const store = createMemoryStore()
        const limiter = createRateLimiter(store)
        expect((await limiter.check('ip-a', 2, WINDOW_MS, 1000)).allowed).toBe(true)
        expect((await limiter.check('ip-a', 2, WINDOW_MS, 1000)).allowed).toBe(true)
        const third = await limiter.check('ip-a', 2, WINDOW_MS, 1000)
        expect(third.allowed).toBe(false)
        expect(third.retryAfterSeconds).toBeGreaterThanOrEqual(1)
        expect(third.storageError).toBeUndefined()
    })

    it('存储异常时保守拒绝并标记 storageError', async () => {
        const store: AuthStore = {
            ...createMemoryStore(),
            consumeRateWindow: async () => {
                throw new Error('storage down')
            },
        }
        const limiter = createRateLimiter(store)
        const decision = await limiter.check('ip-b', 10, WINDOW_MS, 1000)
        expect(decision.allowed).toBe(false)
        expect(decision.storageError).toBe(true)
    })

    it('放行路径每次回源精确计数，不缓存放行结果', async () => {
        const store = createMemoryStore()
        let consumeCalls = 0
        const spyStore: AuthStore = {
            ...store,
            consumeRateWindow: async (key, windowMs, nowMs) => {
                consumeCalls += 1
                return store.consumeRateWindow(key, windowMs, nowMs)
            },
        }
        const limiter = createRateLimiter(spyStore)
        await limiter.check('ip-c', 10, WINDOW_MS, 1000)
        await limiter.check('ip-c', 10, WINDOW_MS, 1000)
        expect(consumeCalls).toBe(2)
    })

    it('拒绝结果进入内存快通道，有效期内不再回源', async () => {
        const store = createMemoryStore()
        let consumeCalls = 0
        const spyStore: AuthStore = {
            ...store,
            consumeRateWindow: async (key, windowMs, nowMs) => {
                consumeCalls += 1
                return store.consumeRateWindow(key, windowMs, nowMs)
            },
        }
        const limiter = createRateLimiter(spyStore)
        expect((await limiter.check('ip-d', 1, WINDOW_MS, 1000)).allowed).toBe(true)
        expect((await limiter.check('ip-d', 1, WINDOW_MS, 1000)).allowed).toBe(false)
        await limiter.check('ip-d', 1, WINDOW_MS, 1000)
        await limiter.check('ip-d', 1, WINDOW_MS, 1000)
        expect(consumeCalls).toBe(2)
    })
})
