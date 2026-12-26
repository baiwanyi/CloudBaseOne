/**
 * 预拉取短 Key 缓存：按租户缓存多域聚合快照，并在内部写入成功后主动失效。
 * 复用约定：复用 runtime 的 createTtlCache，与 options 云函数同构的缓存门面。
 * 关键约束：15 秒 TTL 收敛多实例数据，同实例写入后立即失效；键只含租户 ID，不含敏感信息。
 */
import { createTtlCache } from 'cloudfunctionone/runtime/middleware'

export interface PrefetchSnapshot {
    dailyStats: unknown
    forecasts: unknown
    alerts: unknown
    sceneStats: unknown
}

export interface PrefetchCache {
    load(tenantId: number, loader: () => Promise<PrefetchSnapshot>): Promise<PrefetchSnapshot>
    invalidate(tenantId: number): void
}

const PREFETCH_TTL_MS = 15_000
const PREFETCH_MAX_ENTRIES = 100

export function createPrefetchCache(): PrefetchCache {
    const cache = createTtlCache<PrefetchSnapshot>(PREFETCH_TTL_MS, {
        maxEntries: PREFETCH_MAX_ENTRIES,
    })
    const keyOf = (tenantId: number): string => `prefetch:${tenantId}`
    return {
        load: (tenantId, loader) => cache.getOrLoad(keyOf(tenantId), loader),
        invalidate: (tenantId) => cache.invalidate(keyOf(tenantId)),
    }
}

export const defaultPrefetchCache = createPrefetchCache()
