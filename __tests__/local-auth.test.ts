/**
 * 本地身份源测试：覆盖 scrypt 哈希自描述、恒时校验、用户名白名单、防枚举与建号幂等。
 * 复用约定：注入内存 AuthStore，纯逻辑测试不连库、不启 HTTP 服务。
 * 关键约束：畸形哈希一律校验失败；明文密码不落库；用户不存在与密码错误均返回 null。
 */
import { describe, expect, it } from 'vitest'
import {
    assertUsername,
    authenticateLocalUser,
    createLocalUser,
    hashPassword,
    verifyPassword,
} from '../cloudfunctions/auth/lib/local-auth'
import { createMemoryStore } from '../cloudfunctions/auth/lib/store'

describe('assertUsername', () => {
    it('接受合法 ASCII 用户名', () => {
        expect(assertUsername('alice@example.com')).toBe('alice@example.com')
        expect(assertUsername('user_1-x')).toBe('user_1-x')
    })

    it('拒绝空用户名、超长与非法字符', () => {
        expect(() => assertUsername('')).toThrow()
        expect(() => assertUsername('a'.repeat(65))).toThrow()
        expect(() => assertUsername('user:name')).toThrow()
        expect(() => assertUsername('中文')).toThrow()
    })
})

describe('scrypt 密码哈希', () => {
    it('哈希为自描述格式且同一密码两次哈希不同', async () => {
        const first = await hashPassword('password-1')
        const second = await hashPassword('password-1')
        expect(first).toMatch(/^scrypt\$\d+\$\d+\$\d+\$/u)
        expect(first).not.toBe(second)
    })

    it('正确密码校验通过，错误密码失败', async () => {
        const hash = await hashPassword('correct-password')
        expect(await verifyPassword('correct-password', hash)).toBe(true)
        expect(await verifyPassword('wrong-password', hash)).toBe(false)
    })

    it('畸形哈希一律返回 false 不抛错', async () => {
        expect(await verifyPassword('x', 'not-a-hash')).toBe(false)
        expect(await verifyPassword('x', 'scrypt$abc$8$1$c2FsdA==$aGFzaA==')).toBe(false)
        expect(await verifyPassword('x', 'scrypt$16384$8$1$!!!$!!!')).toBe(false)
    })
})

describe('本地用户建号与登录', () => {
    it('建号后可用正确密码登录', async () => {
        const store = createMemoryStore()
        const user = await createLocalUser(store, { username: 'alice', password: 'secret-1' })
        expect(user.username).toBe('alice')
        const logged = await authenticateLocalUser(store, 'alice', 'secret-1')
        expect(logged?.uid).toBe(user.uid)
    })

    it('明文密码不落库', async () => {
        const store = createMemoryStore()
        await createLocalUser(store, { username: 'bob', password: 'plain-secret' })
        const doc = await store.getLocalUser('bob')
        expect(doc?.passwordHash).not.toContain('plain-secret')
        expect(JSON.stringify(doc)).not.toContain('plain-secret')
    })

    it('用户不存在与密码错误均返回 null', async () => {
        const store = createMemoryStore()
        await createLocalUser(store, { username: 'carol', password: 'secret-1' })
        expect(await authenticateLocalUser(store, 'nobody', 'secret-1')).toBeNull()
        expect(await authenticateLocalUser(store, 'carol', 'wrong')).toBeNull()
    })

    it('用户不存在时走等代价校验且不同密码均返回 null', async () => {
        const store = createMemoryStore()
        await createLocalUser(store, { username: 'carol', password: 'secret-1' })
        expect(await authenticateLocalUser(store, 'nobody', 'secret-1')).toBeNull()
        expect(await authenticateLocalUser(store, 'nobody', 'wrong')).toBeNull()
    })

    it('重复建号抛错，不覆盖既有密码', async () => {
        const store = createMemoryStore()
        await createLocalUser(store, { username: 'dave', password: 'first-secret' })
        await expect(createLocalUser(store, { username: 'dave', password: 'second-secret' })).rejects.toThrow()
        expect(await authenticateLocalUser(store, 'dave', 'first-secret')).not.toBeNull()
        expect(await authenticateLocalUser(store, 'dave', 'second-secret')).toBeNull()
    })

    it('返回的用户投影不含密码哈希', async () => {
        const store = createMemoryStore()
        await createLocalUser(store, { username: 'erin', password: 'secret-1' })
        const user = await authenticateLocalUser(store, 'erin', 'secret-1')
        expect(user).not.toHaveProperty('passwordHash')
    })

    it('用户名含连续点时被拒绝，避免文档 ID 非法', async () => {
        const store = createMemoryStore()
        await expect(createLocalUser(store, { username: 'a..b', password: 'secret-1' })).rejects.toThrow()
    })

    it('密码过短或过长时拒绝建号', async () => {
        const store = createMemoryStore()
        await expect(createLocalUser(store, { username: 'frank', password: 'short' })).rejects.toThrow()
        await expect(createLocalUser(store, { username: 'frank', password: 'a'.repeat(257) })).rejects.toThrow()
    })
})
