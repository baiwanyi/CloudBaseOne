/**
 * 小程序预拉取短 Key 缓存：按租户、场景码、顾客与模块哈希缓存 300 秒聚合快照。
 * 复用约定：复用 runtime 的 createTtlCache，与 dashboard 云函数缓存门面同构。
 * 关键约束：键不含 openid 与令牌明文；价格与库存由服务端每次实时聚合，不跨顾客复用缓存。
 */
import { createTtlCache } from 'cloudfunctionone/runtime/middleware'
import type { ScenePrefetchBundle } from './rpc'

export interface ScenePrefetchCache {
    load(key: string, loader: () => Promise<ScenePrefetchBundle>): Promise<ScenePrefetchBundle>
    invalidate(key: string): void
}

const PREFETCH_TTL_MS = 300_000
const PREFETCH_MAX_ENTRIES = 100

export function createScenePrefetchCache(): ScenePrefetchCache {
    const cache = createTtlCache<ScenePrefetchBundle>(PREFETCH_TTL_MS, { maxEntries: PREFETCH_MAX_ENTRIES })
    return {
        load: (key, loader) => cache.getOrLoad(key, loader),
        invalidate: (key) => cache.invalidate(key),
    }
}

export const defaultScenePrefetchCache = createScenePrefetchCache()
