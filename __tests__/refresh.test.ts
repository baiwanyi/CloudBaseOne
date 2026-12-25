/**
 * 刷新令牌轮换测试：覆盖签发、一次性消费、恒时校验、过期/撤销拒绝与批量吊销。
 * 复用约定：注入内存 AuthStore，纯逻辑测试不连库、不启 HTTP 服务。
 * 关键约束：令牌自包含 jti 前缀；消费后立即失效防重放；库内只存摘要不存明文。
 */
import { describe, expect, it } from 'vitest'
import {
    consumeRefreshToken,
    issueRefreshToken,
    refreshTokenJti,
    revokeRefreshTokensByUid,
} from '../cloudfunctions/auth/lib/refresh'
import { createMemoryStore } from '../cloudfunctions/auth/lib/store'

const NOW = 1_800_000_000_000

describe('issueRefreshToken', () => {
    it('签发令牌自包含 32 位 jti 前缀，库内只存摘要', async () => {
        const store = createMemoryStore()
        const issued = await issueRefreshToken(store, 'uid-1', 'sid-1', NOW)
        expect(issued.token).toMatch(/^[0-9a-f]{32}\.[0-9a-f]{64}$/u)
        expect(issued.token.startsWith(issued.jti)).toBe(true)
        const doc = await store.getRefreshToken(issued.jti)
        expect(doc?.tokenHash).not.toContain(issued.token)
        expect(JSON.stringify(doc)).not.toContain(issued.token)
    })
})

describe('consumeRefreshToken', () => {
    it('正确令牌消费成功并返回上下文', async () => {
        const store = createMemoryStore()
        const issued = await issueRefreshToken(store, 'uid-1', 'sid-1', NOW)
        const context = await consumeRefreshToken(store, issued.token, NOW + 1000)
        expect(context?.uid).toBe('uid-1')
        expect(context?.sessionId).toBe('sid-1')
    })

    it('同一令牌二次消费被拒（一次性轮换）', async () => {
        const store = createMemoryStore()
        const issued = await issueRefreshToken(store, 'uid-1', 'sid-1', NOW)
        await consumeRefreshToken(store, issued.token, NOW + 1000)
        expect(await consumeRefreshToken(store, issued.token, NOW + 1000)).toBeNull()
    })

    it('篡改令牌被拒', async () => {
        const store = createMemoryStore()
        const issued = await issueRefreshToken(store, 'uid-1', 'sid-1', NOW)
        const tampered = `${issued.jti}.${issued.token[33] === 'f' ? '0' : 'f'}${issued.token.slice(34)}`
        expect(await consumeRefreshToken(store, tampered, NOW + 1000)).toBeNull()
    })

    it('格式非法令牌被拒', async () => {
        const store = createMemoryStore()
        expect(await consumeRefreshToken(store, 'not-a-token', NOW)).toBeNull()
        expect(await consumeRefreshToken(store, '', NOW)).toBeNull()
    })

    it('过期令牌被拒', async () => {
        const store = createMemoryStore()
        const issued = await issueRefreshToken(store, 'uid-1', 'sid-1', NOW, 60)
        expect(await consumeRefreshToken(store, issued.token, NOW + 61_000)).toBeNull()
    })

    it('不存在的 jti 被拒', async () => {
        const store = createMemoryStore()
        const fake = `${'a'.repeat(32)}.${'b'.repeat(64)}`
        expect(await consumeRefreshToken(store, fake, NOW)).toBeNull()
    })

    it('超过家族绝对寿命时拒绝消费', async () => {
        const store = createMemoryStore()
        const issued = await issueRefreshToken(store, 'uid-1', 'sid-1', NOW, 60, undefined, NOW + 120_000)
        expect(await consumeRefreshToken(store, issued.token, NOW + 121_000)).toBeNull()
    })

    it('轮换令牌沿用家族标识与绝对到期时间', async () => {
        const store = createMemoryStore()
        const issued = await issueRefreshToken(store, 'uid-1', 'sid-1', NOW, 60, 'family-1', NOW + 120_000)
        const rotated = await issueRefreshToken(store, 'uid-1', 'sid-2', NOW + 1000, 60, 'family-1', NOW + 120_000)
        expect(refreshTokenJti(issued.token)).toBe(issued.jti)
        expect((await store.getRefreshToken(rotated.jti))?.familyId).toBe('family-1')
        expect((await store.getRefreshToken(rotated.jti))?.absoluteExpiresAt).toBe(NOW + 120_000)
    })

    it('按家族吊销可阻断历史轮换链', async () => {
        const store = createMemoryStore()
        const first = await issueRefreshToken(store, 'uid-1', 'sid-1', NOW, 60, 'family-1', NOW + 120_000)
        const second = await issueRefreshToken(store, 'uid-1', 'sid-2', NOW + 1000, 60, 'family-1', NOW + 120_000)
        await store.revokeRefreshTokensByFamily('family-1')
        expect(await consumeRefreshToken(store, first.token, NOW + 2000)).toBeNull()
        expect(await consumeRefreshToken(store, second.token, NOW + 2000)).toBeNull()
    })
})

describe('revokeRefreshTokensByUid', () => {
    it('批量吊销该用户全部未撤销令牌，不影响其他用户', async () => {
        const store = createMemoryStore()
        const first = await issueRefreshToken(store, 'uid-1', 'sid-1', NOW)
        const second = await issueRefreshToken(store, 'uid-1', 'sid-2', NOW)
        const other = await issueRefreshToken(store, 'uid-2', 'sid-3', NOW)
        await revokeRefreshTokensByUid(store, 'uid-1')
        expect(await consumeRefreshToken(store, first.token, NOW + 1)).toBeNull()
        expect(await consumeRefreshToken(store, second.token, NOW + 1)).toBeNull()
        expect((await consumeRefreshToken(store, other.token, NOW + 1))?.uid).toBe('uid-2')
    })

    it('重复批量吊销幂等', async () => {
        const store = createMemoryStore()
        const issued = await issueRefreshToken(store, 'uid-1', 'sid-1', NOW)
        await revokeRefreshTokensByUid(store, 'uid-1')
        await revokeRefreshTokensByUid(store, 'uid-1')
        expect(await consumeRefreshToken(store, issued.token, NOW + 1)).toBeNull()
    })
})
