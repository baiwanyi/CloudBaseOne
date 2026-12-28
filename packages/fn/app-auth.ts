/**
 * 应用凭证工具：生成 appKey/appSecret、计算密钥摘要与签发/校验短期 HMAC 令牌。
 * 复用约定：服务端以 CLOUDBASE_APIKEY 作为 HMAC 密钥，令牌校验 fail-closed 返回 null。
 * 关键约束：只保存 SHA-256 摘要不保存明文；令牌含 exp 且用常量时间比对签名；调用方须再核验凭证状态与 scopes。
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { isRecord } from 'cloudfunctionone/runtime/middleware'

/** 应用令牌载荷 */
export interface AppTokenPayload {
    readonly appKey: string
    readonly scopes: readonly string[]
    readonly exp: number
}

/** 生成应用标识：ak_ + 32 位十六进制 */
export function createAppKey(): string {
    return `ak_${randomBytes(16).toString('hex')}`
}

/** 生成应用密钥：64 位十六进制，仅签发响应返回一次 */
export function createAppSecret(): string {
    return randomBytes(32).toString('hex')
}

/** 计算应用密钥摘要：仅摘要落库 */
export function hashAppSecret(secret: string): string {
    return createHash('sha256').update(secret).digest('hex')
}

/** 签发短期应用令牌，默认有效期 1 小时 */
export function issueAppToken(
    signingKey: string,
    payload: { readonly appKey: string; readonly scopes: readonly string[] },
    ttlSeconds = 3600,
): string {
    const body = Buffer.from(
        JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }),
    ).toString('base64url')
    const signature = createHmac('sha256', signingKey).update(body).digest('base64url')
    return `${body}.${signature}`
}

/** 校验应用令牌签名与有效期，失败返回 null */
export function verifyAppToken(signingKey: string, token: string): AppTokenPayload | null {
    const parts = token.split('.')
    if (parts.length !== 2) return null
    const [body, signature] = parts
    if (body === undefined || signature === undefined) return null
    const expected = createHmac('sha256', signingKey).update(body).digest('base64url')
    const actualBytes = Buffer.from(signature)
    const expectedBytes = Buffer.from(expected)
    if (actualBytes.length !== expectedBytes.length || !timingSafeEqual(actualBytes, expectedBytes)) return null
    try {
        const parsed: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
        if (!isRecord(parsed)) return null
        const { appKey, scopes, exp } = parsed
        if (typeof appKey !== 'string' || !appKey.startsWith('ak_')) return null
        if (typeof exp !== 'number' || exp <= Date.now() / 1000) return null
        if (!Array.isArray(scopes) || !scopes.every((item): item is string => typeof item === 'string')) return null
        return { appKey, scopes, exp }
    } catch {
        return null
    }
}
