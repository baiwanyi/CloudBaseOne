/**
 * 票据撤销测试：覆盖指纹不可逆、撤销查询、内存缓存与存储异常 fail-closed。
 * 复用约定：注入内存 AuthStore，纯逻辑测试不连库、不启 HTTP 服务。
 * 关键约束：只存 sha256 指纹不存明文；存储异常时抛 AuthStorageError 由入口归一为 503。
 */
import { describe, expect, it } from 'vitest'
import { AuthStorageError } from '../cloudfunctions/auth/lib/response'
import { createMemoryStore, type AuthStore } from '../cloudfunctions/auth/lib/store'
import { createTicketRevoker, fingerprintOf } from '../cloudfunctions/auth/lib/ticket-revoke'

const NOW = 1_800_000_000_000

describe('fingerprintOf', () => {
    it('输出 64 位十六进制且不含明文票据', () => {
        const token = 'header.payload.signature'
        const fingerprint = fingerprintOf(token)
        expect(fingerprint).toMatch(/^[0-9a-f]{64}$/u)
        expect(fingerprint).not.toContain(token)
    })

    it('同一票据指纹稳定，不同票据指纹不同', () => {
        expect(fingerprintOf('token-a')).toBe(fingerprintOf('token-a'))
        expect(fingerprintOf('token-a')).not.toBe(fingerprintOf('token-b'))
    })
})

describe('createTicketRevoker', () => {
    it('未撤销票据返回 false', async () => {
        const revoker = createTicketRevoker(createMemoryStore())
        expect(await revoker.isRevoked(fingerprintOf('token-a'))).toBe(false)
    })

    it('撤销后查询返回 true', async () => {
        const revoker = createTicketRevoker(createMemoryStore())
        const fingerprint = fingerprintOf('token-a')
        await revoker.revoke(fingerprint, 'uid-1', 'logout', NOW)
        expect(await revoker.isRevoked(fingerprint)).toBe(true)
    })

    it('撤销记录只存指纹与白名单字段', async () => {
        const store = createMemoryStore()
        const revoker = createTicketRevoker(store)
        const fingerprint = fingerprintOf('token-a')
        await revoker.revoke(fingerprint, 'uid-1', 'logout', NOW)
        const doc = await store.getRevokedTicket(fingerprint)
        expect(doc?.fingerprint).toBe(fingerprint)
        expect(doc?.uid).toBe('uid-1')
        expect(JSON.stringify(doc)).not.toContain('token-a')
    })

    it('重复撤销幂等', async () => {
        const revoker = createTicketRevoker(createMemoryStore())
        const fingerprint = fingerprintOf('token-a')
        await revoker.revoke(fingerprint, 'uid-1', 'logout', NOW)
        await revoker.revoke(fingerprint, 'uid-1', 'logout', NOW + 1)
        expect(await revoker.isRevoked(fingerprint)).toBe(true)
    })

    it('存储异常时 fail-closed 抛 AuthStorageError', async () => {
        const store: AuthStore = {
            ...createMemoryStore(),
            getRevokedTicket: async () => {
                throw new Error('storage down')
            },
        }
        const revoker = createTicketRevoker(store)
        await expect(revoker.isRevoked(fingerprintOf('token-a'))).rejects.toBeInstanceOf(AuthStorageError)
    })

    it('撤销结果进入缓存，有效期内不再回源', async () => {
        const store = createMemoryStore()
        let queryCalls = 0
        const spyStore: AuthStore = {
            ...store,
            getRevokedTicket: async (fingerprint) => {
                queryCalls += 1
                return store.getRevokedTicket(fingerprint)
            },
        }
        const revoker = createTicketRevoker(spyStore)
        const fingerprint = fingerprintOf('token-a')
        await revoker.revoke(fingerprint, 'uid-1', 'logout', NOW)
        await revoker.isRevoked(fingerprint)
        await revoker.isRevoked(fingerprint)
        expect(queryCalls).toBe(0)
    })
})
