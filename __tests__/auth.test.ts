/**
 * 认证核心逻辑测试：覆盖会话签发/滑动续期/吊销、CSRF 恒定时间校验与封禁计数。
 * 复用约定：注入内存 AuthStore 与测试配置，纯逻辑测试不连库、不启 HTTP 服务。
 * 关键约束：负向用例必须证明过期会话被拒、CSRF 错误被拒、封禁作用域键已规范化。
 */
import { describe, expect, it } from 'vitest'
import type { AuthFunctionConfig } from '../cloudfunctions/auth/lib/config'
import { clearUsernameBlocks, isBlocked, normalizeScopeKey, recordFailure } from '../cloudfunctions/auth/lib/lockout'
import {
    buildRefreshCookie,
    buildSessionCookie,
    createSession,
    issueCsrfToken,
    readRefreshCookie,
    readSessionCookie,
    resolveAndRenew,
    verifyCsrfToken,
} from '../cloudfunctions/auth/lib/session'
import { createMemoryStore, type AuthStore } from '../cloudfunctions/auth/lib/store'

/** 测试配置：短 TTL 与阈值，便于断言续期与封禁 */
function makeConfig(overrides: Partial<AuthFunctionConfig> = {}): AuthFunctionConfig {
    return {
        envId: 'test-env',
        region: null,
        apiKey: 'test-api-key',
        sessionKey: Buffer.alloc(32, 1),
        csrfSecret: 'test-csrf-secret',
        sessionTtlSeconds: 30 * 24 * 3600,
        absoluteSessionTtlSeconds: 30 * 24 * 3600,
        renewThresholdSeconds: 15 * 24 * 3600,
        blockWindowSeconds: 300,
        maxIpFailures: 10,
        maxUserFailures: 5,
        blockDurationSeconds: 1800,
        rateLimitWindowSeconds: 60,
        loginRateLimit: 30,
        globalRateLimit: 100,
        refreshEnabled: false,
        refreshTtlSeconds: 7 * 24 * 3600,
        corsOrigins: [],
        ...overrides,
    }
}

const NOW = 1_800_000_000_000

describe('会话签发与解析', () => {
    it('签发的会话可被解析且未续期', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const resolved = await resolveAndRenew(store, config, doc.sid, NOW)
        expect(resolved).not.toBeNull()
        expect(resolved?.uid).toBe('uid-1')
        expect(resolved?.renewed).toBe(false)
    })

    it('剩余 TTL 低于阈值时滑动续期', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ renewThresholdSeconds: 15 * 24 * 3600 })
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const nearExpiry = doc.expiresAt - 10 * 24 * 3600 * 1000
        const resolved = await resolveAndRenew(store, config, doc.sid, nearExpiry)
        expect(resolved?.renewed).toBe(true)
        const updated = await store.getSession(doc.sid)
        expect(updated?.expiresAt).toBe(Math.min(nearExpiry + config.sessionTtlSeconds * 1000, doc.absoluteExpiresAt))
    })

    it('sid 为 64 位十六进制且不重复', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const first = await createSession(store, config, 'uid-1', 'password', NOW)
        const second = await createSession(store, config, 'uid-1', 'password', NOW)
        expect(first.sid).toMatch(/^[0-9a-f]{64}$/u)
        expect(first.sid).not.toBe(second.sid)
    })
})

describe('会话失效', () => {
    it('已撤销会话不可解析', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        await store.revokeSession(doc.sid)
        expect(await resolveAndRenew(store, config, doc.sid, NOW)).toBeNull()
    })

    it('过期会话不可解析', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        expect(await resolveAndRenew(store, config, doc.sid, doc.expiresAt + 1)).toBeNull()
    })

    it('不存在的会话不可解析', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        expect(await resolveAndRenew(store, config, 'nonexistent', NOW)).toBeNull()
    })

    it('按 uid 批量吊销使所有会话失效', async () => {
        const store: AuthStore = createMemoryStore()
        const config = makeConfig()
        const first = await createSession(store, config, 'uid-1', 'password', NOW)
        const second = await createSession(store, config, 'uid-1', 'password', NOW)
        await store.revokeByUid('uid-1')
        expect(await resolveAndRenew(store, config, first.sid, NOW)).toBeNull()
        expect(await resolveAndRenew(store, config, second.sid, NOW)).toBeNull()
    })

    it('重复吊销幂等且不误伤其他 uid', async () => {
        const store: AuthStore = createMemoryStore()
        const config = makeConfig()
        const target = await createSession(store, config, 'uid-1', 'password', NOW)
        const other = await createSession(store, config, 'uid-2', 'password', NOW)
        await store.revokeByUid('uid-1')
        await store.revokeByUid('uid-1')
        expect(await resolveAndRenew(store, config, target.sid, NOW)).toBeNull()
        expect(await resolveAndRenew(store, config, other.sid, NOW)).not.toBeNull()
    })
})

describe('CSRF 校验', () => {
    it('正确 token 校验通过', () => {
        const config = makeConfig()
        const token = issueCsrfToken(config, 'sid-1')
        expect(verifyCsrfToken(config, 'sid-1', token)).toBe(true)
    })

    it('错误 token 被拒', () => {
        const config = makeConfig()
        expect(verifyCsrfToken(config, 'sid-1', 'wrong-token')).toBe(false)
    })

    it('不同 sid 的 token 不可互换', () => {
        const config = makeConfig()
        const token = issueCsrfToken(config, 'sid-1')
        expect(verifyCsrfToken(config, 'sid-2', token)).toBe(false)
    })
})

describe('Cookie 构造与解析', () => {
    it('Cookie 含 HttpOnly/Secure/Path 且默认 SameSite=Strict', () => {
        const cookie = buildSessionCookie('sid-1', 2592000, false)
        expect(cookie).toContain('HttpOnly')
        expect(cookie).toContain('Secure')
        expect(cookie).toContain('Path=/')
        expect(cookie).toContain('SameSite=Strict')
    })

    it('跨站 Cookie 使用 SameSite=None', () => {
        expect(buildSessionCookie('sid-1', 2592000, true)).toContain('SameSite=None')
    })

    it('过期 Cookie 清空值并置 Max-Age=0', () => {
        const cookie = buildSessionCookie('sid-1', 2592000, false, true)
        expect(cookie).toContain('wbo_sid=')
        expect(cookie).toContain('Max-Age=0')
        expect(cookie).toContain('Expires=Thu, 01 Jan 1970')
    })

    it('从 Cookie 头解析 sid', () => {
        expect(readSessionCookie('foo=1; wbo_sid=abc123; bar=2')).toBe('abc123')
        expect(readSessionCookie(undefined)).toBeNull()
        expect(readSessionCookie('foo=1')).toBeNull()
    })

    it('刷新 Cookie 独立命名且可解析', () => {
        const cookie = buildRefreshCookie('refresh-token', 604800, false)
        expect(cookie).toContain('wbo_refresh=refresh-token')
        expect(cookie).toContain('HttpOnly')
        expect(cookie).toContain('Secure')
        expect(readRefreshCookie(`wbo_sid=abc; ${cookie}`)).toBe('refresh-token')
    })

    it('过期刷新 Cookie 清空值并置 Max-Age=0', () => {
        const cookie = buildRefreshCookie('', 604800, false, true)
        expect(cookie).toContain('wbo_refresh=')
        expect(cookie).toContain('Max-Age=0')
        expect(readRefreshCookie(cookie)).toBeNull()
    })
})

describe('会话绝对寿命', () => {
    it('达到绝对寿命上限时即使未过期也拒绝续期', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ absoluteSessionTtlSeconds: 10 * 24 * 3600 })
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        expect(doc.expiresAt).toBe(NOW + 10 * 24 * 3600 * 1000)
        expect(await resolveAndRenew(store, config, doc.sid, NOW + 9 * 24 * 3600 * 1000)).not.toBeNull()
        expect(await resolveAndRenew(store, config, doc.sid, NOW + 10 * 24 * 3600 * 1000)).toBeNull()
    })
})

describe('封禁计数', () => {
    it('作用域键经摘要映射为合法文档 ID 且不碰撞', () => {
        const key = normalizeScopeKey('user:123@x')
        expect(key).toMatch(/^[0-9a-f]{64}$/u)
        expect(key).not.toBe(normalizeScopeKey('user_123_x'))
    })

    it('账号维度达阈值后触发封禁', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxUserFailures: 3 })
        let isBlockedNow = false
        for (let attempt = 0; attempt < 3; attempt += 1) {
            isBlockedNow = await recordFailure(store, config, 'username', 'alice', NOW)
        }
        expect(isBlockedNow).toBe(true)
        expect(await isBlocked(store, 'username', 'alice', NOW)).toBe(true)
    })

    it('封禁到期后 isBlocked 返回 false', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxUserFailures: 1, blockDurationSeconds: 60 })
        await recordFailure(store, config, 'username', 'alice', NOW)
        expect(await isBlocked(store, 'username', 'alice', NOW + 61_000)).toBe(false)
    })

    it('登录成功后清除账号封禁', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxUserFailures: 1 })
        await recordFailure(store, config, 'username', 'alice', NOW)
        expect(await isBlocked(store, 'username', 'alice', NOW)).toBe(true)
        await clearUsernameBlocks(store, 'alice')
        expect(await isBlocked(store, 'username', 'alice', NOW)).toBe(false)
    })

    it('IP 与账号维度独立计数', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxIpFailures: 2, maxUserFailures: 5 })
        await recordFailure(store, config, 'ip', '1.2.3.4', NOW)
        const isNowBlocked = await recordFailure(store, config, 'ip', '1.2.3.4', NOW)
        expect(isNowBlocked).toBe(true)
        expect(await isBlocked(store, 'username', '1.2.3.4', NOW)).toBe(false)
    })
})
