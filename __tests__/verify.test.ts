/**
 * 访问令牌核验负向测试：覆盖伪造 token、不存在 uid、时窗异常与 verifier 异常。
 * 复用约定：用纯函数注入 verifier，不依赖真实 CloudBase 环境；JWT 由 helper 现场构造。
 * 关键约束：任何异常路径都必须返回 null，验证 fail-closed 不降级信任本地解码值。
 */
import { describe, expect, it } from 'vitest'
import { AuthStorageError } from '../cloudfunctions/auth/lib/response'
import { verifyAccessToken, verifyAccessTokenClaims, type UidVerifier } from '../cloudfunctions/auth/lib/verify'

/** 固定时窗基准：2026-01-01T00:00:00Z，单位秒 */
const NOW = 1767225600

/** 构造测试用 JWT：仅编码 payload，签名段填占位，核验逻辑不校验签名 */
function makeToken(payload: Record<string, unknown>): string {
    const header = Buffer.from('{"alg":"RS256","typ":"JWT"}').toString('base64url')
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
    return `${header}.${body}.signature`
}

/** 正常时窗内的 payload */
function validPayload(uid = 'user-123'): Record<string, unknown> {
    return { uid, exp: NOW + 3600, iat: NOW - 60 }
}

/** 用原始 JSON 字符串构造 token，供 JSON.parse 产生 Infinity 等非字面量可表达的值 */
function makeRawToken(json: string): string {
    const body = Buffer.from(json).toString('base64url')
    return `h.${body}.signature`
}

/** 恒按入参 uid 通过的 verifier */
function acceptVerifier(): UidVerifier {
    return async (uid): Promise<string | null> => uid
}

/** 恒拒绝的 verifier（模拟用户不存在） */
function absentVerifier(): UidVerifier {
    return async (): Promise<null> => null
}

describe('verifyAccessToken', () => {
    it('合法令牌返回核验后的 uid', async () => {
        const token = makeToken(validPayload())
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBe('user-123')
    })

    it('撤销检查返回 true 时拒绝令牌', async () => {
        const token = makeToken(validPayload())
        const revoked = async (): Promise<boolean> => true
        await expect(verifyAccessToken(token, acceptVerifier(), NOW, revoked)).resolves.toBeNull()
    })

    it('撤销检查返回 false 时正常核验', async () => {
        const token = makeToken(validPayload())
        const notRevoked = async (): Promise<boolean> => false
        await expect(verifyAccessToken(token, acceptVerifier(), NOW, notRevoked)).resolves.toBe('user-123')
    })

    it('verifier 返回 uid 不一致时拒绝（防身份漂移）', async () => {
        const token = makeToken(validPayload())
        const verifier: UidVerifier = async (): Promise<string> => 'other-user'
        await expect(verifyAccessToken(token, verifier, NOW)).resolves.toBeNull()
    })

    it('伪造 token（非三段）返回 null', async () => {
        await expect(verifyAccessToken('not-a-jwt', acceptVerifier(), NOW)).resolves.toBeNull()
    })

    it('超长 token 返回 null', async () => {
        const token = 'a'.repeat(9000)
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBeNull()
    })

    it('verifier 抛异常时按系统异常拒绝放行', async () => {
        const token = makeToken(validPayload())
        const verifier: UidVerifier = async (): Promise<never> => {
            throw new Error('storage down')
        }
        await expect(verifyAccessToken(token, verifier, NOW)).resolves.toBeNull()
    })

    it('verifier 返回 null（用户不存在）时拒绝放行', async () => {
        const token = makeToken(validPayload())
        await expect(verifyAccessToken(token, absentVerifier(), NOW)).resolves.toBeNull()
    })

    it('缺失 exp 返回 null', async () => {
        const token = makeToken({ uid: 'u1', iat: NOW - 10 })
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBeNull()
    })

    it('exp 为 Infinity 时拒绝（绕过防护）', async () => {
        const token = makeRawToken(`{"uid":"u1","exp":1e400,"iat":${NOW - 10}}`)
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBeNull()
    })

    it('exp 已过期返回 null', async () => {
        const token = makeToken({ uid: 'u1', exp: NOW - 1, iat: NOW - 100 })
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBeNull()
    })

    it('iat 缺失视为伪造，返回 null', async () => {
        const token = makeToken({ uid: 'u1', exp: NOW + 3600 })
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBeNull()
    })

    it('iat 为未来时间视为伪造，返回 null', async () => {
        const token = makeToken({ uid: 'u1', exp: NOW + 3600, iat: NOW + 100 })
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBeNull()
    })

    it('iat 早于 7 天窗口视为伪造，返回 null', async () => {
        const token = makeToken({ uid: 'u1', exp: NOW + 3600, iat: NOW - 8 * 24 * 3600 })
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBeNull()
    })

    it('uid 超长视为畸形载荷，返回 null', async () => {
        const token = makeToken({ uid: 'u'.repeat(129), exp: NOW + 3600, iat: NOW })
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBeNull()
    })

    it('缺失 uid/sub/user_id 返回 null', async () => {
        const token = makeToken({ exp: NOW + 3600, iat: NOW })
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBeNull()
    })

    it('兼容从 sub 字段提取 uid', async () => {
        const token = makeToken({ sub: 'sub-user', exp: NOW + 3600, iat: NOW })
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBe('sub-user')
    })

    it('兼容从 user_id 字段提取 uid', async () => {
        const token = makeToken({ user_id: 'uid-user', exp: NOW + 3600, iat: NOW })
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBe('uid-user')
    })

    it('uid 字段优先于 sub/user_id', async () => {
        const token = makeToken({ uid: 'primary', sub: 'secondary', exp: NOW + 3600, iat: NOW })
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBe('primary')
    })

    it('不同候选字段值不一致时按网关核验结果命中正确 uid', async () => {
        const token = makeToken({ uid: 'legacy-wrong', sub: 'real-user', exp: NOW + 3600, iat: NOW })
        const verifier: UidVerifier = async (uid): Promise<string | null> => (uid === 'real-user' ? uid : null)
        await expect(verifyAccessToken(token, verifier, NOW)).resolves.toBe('real-user')
    })

    it('候选字段值相同时只调用一次 verifier', async () => {
        const token = makeToken({ uid: 'same-user', sub: 'same-user', exp: NOW + 3600, iat: NOW })
        let calls = 0
        const verifier: UidVerifier = async (uid): Promise<string | null> => {
            calls += 1
            return uid
        }
        await expect(verifyAccessToken(token, verifier, NOW)).resolves.toBe('same-user')
        expect(calls).toBe(1)
    })

    it('payload 为 JSON 数组时返回 null', async () => {
        const body = Buffer.from('[]').toString('base64url')
        const token = `h.${body}.s`
        await expect(verifyAccessToken(token, acceptVerifier(), NOW)).resolves.toBeNull()
    })

    it('claims 返回受让的 uid 与 iat，供换票校验密码变更时间', async () => {
        const token = makeToken(validPayload())
        await expect(verifyAccessTokenClaims(token, acceptVerifier(), NOW)).resolves.toEqual({
            uid: 'user-123',
            exp: NOW + 3600,
            iat: NOW - 60,
        })
    })

    it('verifier 抛出认证存储异常时上抛（映射 503，而非当作凭证无效）', async () => {
        const token = makeToken(validPayload())
        const verifier: UidVerifier = async (): Promise<never> => {
            throw new AuthStorageError('网关核验超时')
        }
        await expect(verifyAccessToken(token, verifier, NOW)).rejects.toBeInstanceOf(AuthStorageError)
    })
})
