/**
 * 票据撤销黑名单：对已登出/已吊销的 access_token 指纹做服务端强制失效。
 * 复用约定：指纹与 TTL 缓存原语复用框架 crypto 与 cache，撤销记录落 AuthStore 文档集合。
 * 关键约束：只存 sha256 指纹不存明文票据；内存仅缓存已撤销结果；存储异常 fail-closed 抛 AuthStorageError。
 */
import { createTtlCache, sha256Hex } from 'cloudfunctionone/runtime/middleware'
import { AuthStorageError } from './response'
import type { AuthStore } from './store'

/** 已撤销缓存 TTL：1 分钟内不再回源查询 */
const REVOKED_CACHE_TTL_MS = 60_000
/** 缓存容量上限：防随机指纹撑爆内存 */
const REVOKED_CACHE_MAX = 500

/** 计算不可逆票据指纹 */
export function fingerprintOf(ticket: string): string {
    return sha256Hex(ticket)
}

/** 票据撤销器 */
export interface TicketRevoker {
    readonly isRevoked: (fingerprint: string) => Promise<boolean>
    readonly revoke: (fingerprint: string, uid: string, reason: string, nowMs: number) => Promise<void>
}

/** 创建票据撤销器 */
export function createTicketRevoker(store: AuthStore): TicketRevoker {
    const cache = createTtlCache<boolean>(REVOKED_CACHE_TTL_MS, { maxEntries: REVOKED_CACHE_MAX })

    return {
        /** 检查票据是否已被撤销；存储异常时 fail-closed，由入口归一为 503 */
        isRevoked: async (fingerprint: string): Promise<boolean> => {
            const cached = cache.read(fingerprint)
            if (cached.hit && cached.fresh) return true
            try {
                const doc = await store.getRevokedTicket(fingerprint)
                const isRevokedNow = doc !== null
                if (isRevokedNow) cache.set(fingerprint, true)
                return isRevokedNow
            } catch (error) {
                const reason = error instanceof Error ? error.message : String(error)
                throw new AuthStorageError(`指纹 ${fingerprint.slice(0, 8)} 查询异常: ${reason.slice(0, 120)}`)
            }
        },
        /** 撤销票据：写入黑名单并即时刷新缓存，重复登出幂等 */
        revoke: async (fingerprint: string, uid: string, reason: string, nowMs: number): Promise<void> => {
            await store.putRevokedTicket({ fingerprint, uid, reason, revokedAt: nowMs })
            cache.set(fingerprint, true)
        },
    }
}
