/**
 * 会话鉴权逻辑测试：覆盖 Cookie 解析、CSRF 计算与会话身份解析的拒绝路径。
 * 复用约定：注入内存 SessionAuthStore，纯逻辑测试不连库、不启 HTTP 服务。
 * 关键约束：过期/撤销会话、错误 CSRF、权限为空均不得产出可用身份。
 */
import { hmacSha256Hex } from 'cloudfunctionone/runtime/middleware'
import { describe, expect, it } from 'vitest'
import {
    readSessionCookie,
    resolveSessionIdentity,
    verifyCsrfToken,
    type SessionAuthStore,
} from '../cloudfunctions/options/lib/session-auth'
import { isNotFoundError } from '../packages/fn/session-auth'

const SECRET = 'test-csrf-secret'
const SID = 'b'.repeat(64)
const NOW = 1_800_000_000_000

function makeStore(
    overrides: Partial<{
        uid: string
        expiresAt: number
        absoluteExpiresAt: number
        revoked: boolean
        permissions: string[]
    }> = {},
): SessionAuthStore {
    return {
        getSession: async (sid) =>
            sid === SID
                ? {
                      uid: overrides.uid ?? 'uid-1',
                      expiresAt: overrides.expiresAt ?? NOW + 60_000,
                      absoluteExpiresAt: overrides.absoluteExpiresAt ?? NOW + 120_000,
                      revoked: overrides.revoked ?? false,
                  }
                : null,
        readPermissions: async () => overrides.permissions ?? ['options:read'],
    }
}

const csrf = (): string => hmacSha256Hex(SECRET, `csrf:${SID}`)

describe('Cookie 解析', () => {
    it('按名称解析 wbo_sid，缺失返回 null', () => {
        expect(readSessionCookie(`foo=1; wbo_sid=${SID}; bar=2`)).toBe(SID)
        expect(readSessionCookie(undefined)).toBeNull()
        expect(readSessionCookie('foo=1')).toBeNull()
    })
})

describe('CSRF 校验', () => {
    it('正确 token 通过，错误 token 拒绝', () => {
        expect(verifyCsrfToken(SECRET, SID, csrf())).toBe(true)
        expect(verifyCsrfToken(SECRET, SID, 'wrong')).toBe(false)
    })
})

describe('会话身份解析', () => {
    it('有效会话返回 uid 与权限码', async () => {
        const identity = await resolveSessionIdentity(makeStore(), SECRET, `wbo_sid=${SID}`, csrf(), NOW)
        expect(identity?.uid).toBe('uid-1')
        expect(identity?.permissions).toContain('options:read')
    })

    it('缺少 CSRF 头返回 null', async () => {
        expect(await resolveSessionIdentity(makeStore(), SECRET, `wbo_sid=${SID}`, undefined, NOW)).toBeNull()
    })

    it('会话不存在返回 null', async () => {
        expect(await resolveSessionIdentity(makeStore(), SECRET, 'wbo_sid=unknown', csrf(), NOW)).toBeNull()
    })

    it('已撤销会话返回 null', async () => {
        expect(
            await resolveSessionIdentity(makeStore({ revoked: true }), SECRET, `wbo_sid=${SID}`, csrf(), NOW),
        ).toBeNull()
    })

    it('过期会话返回 null', async () => {
        expect(
            await resolveSessionIdentity(makeStore({ expiresAt: NOW - 1 }), SECRET, `wbo_sid=${SID}`, csrf(), NOW),
        ).toBeNull()
    })

    it('超过绝对寿命的会话返回 null', async () => {
        expect(
            await resolveSessionIdentity(
                makeStore({ absoluteExpiresAt: NOW - 1 }),
                SECRET,
                `wbo_sid=${SID}`,
                csrf(),
                NOW,
            ),
        ).toBeNull()
    })
})

describe('生产环境文档不存在错误识别', () => {
    it('message 泛化时仍按 error.code 识别文档不存在', () => {
        const generalized = Object.assign(new Error('服务器内部错误'), { code: 'DOCUMENT_NOT_FOUND' })
        expect(isNotFoundError(generalized)).toBe(true)
        expect(
            isNotFoundError({ code: 'DATABASE_COLLECTION_NOT_EXIST', data: { code: 'DATABASE_COLLECTION_NOT_EXIST' } }),
        ).toBe(true)
        expect(isNotFoundError(Object.assign(new Error('服务器内部错误'), { code: 'DATABASE_TIMEOUT' }))).toBe(false)
    })
})
