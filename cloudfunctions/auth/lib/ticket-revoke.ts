/**
 * 票据撤销黑名单：对已登出/已吊销的 access_token 指纹做服务端强制失效。
 * 复用约定：指纹与 TTL 缓存原语复用框架 crypto 与 cache，撤销记录落 AuthStore 文档集合。
 * 关键约束：只存 sha256 指纹不存明文票据；内存仅缓存已撤销结果；存储异常 fail-open 放行且告警可查。
 */
import { createTtlCache, sha256Hex } from 'cloudfunctionone/runtime/middleware'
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
        /** 检查票据是否已被撤销；存储异常时 fail-open 放行，避免误伤正常用户 */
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
                console.error(`[TicketRevoke] 指纹 ${fingerprint.slice(0, 8)} 查询异常，降级放行: ${reason.slice(0, 120)}`)
                return false
            }
        },
        /**
         * 撤销票据：写入黑名单并即时刷新缓存。
         * 已存在记录时覆盖写入，保证重复登出幂等。
         */
        revoke: async (fingerprint: string, uid: string, reason: string, nowMs: number): Promise<void> => {
            await store.putRevokedTicket({ fingerprint, uid, reason, revokedAt: nowMs })
            cache.set(fingerprint, true)
        },
    }
}
