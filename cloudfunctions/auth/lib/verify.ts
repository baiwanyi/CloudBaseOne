/**
 * 服务端访问令牌核验：把前端换票携带的 CloudBase access_token 还原为可信 uid。
 * 复用约定：解码 JWT 取 uid 后，统一经管理面按 uid 核验用户真实存在，注入 verifier 便于测试。
 * 关键约束：不验证 JWT 签名（平台不公开 JWKS），以按 uid 平台核验作等效信任；任何异常 fail-closed 返回 null；
 * 认证存储/网关不可用类异常（AuthStorageError）上抛，由入口映射 503 与凭证无效区分。
 */
import { AuthStorageError } from './response'

/** JWT payload 最小形状：仅取候选 uid、exp、iat 字段 */
interface TokenWindow {
    uids: readonly string[]
    exp: number
    iat: number
}

/** 平台按 uid 核验函数：确认用户真实存在时返回规范化 uid，否则返回 null；token 供网关校验使用 */
export type UidVerifier = (uid: string, token: string) => Promise<string | null>

/** 票据撤销检查函数：返回 true 表示已撤销，应拒绝 */
export type RevocationCheck = (token: string) => Promise<boolean>

/** 签发时间允许的最大回溯窗口（秒）：超过视为伪造的远期/过期票据 */
const MAX_IAT_AGE_SECONDS = 7 * 24 * 3600

/** 令牌长度上限：超限直接拒绝，避免超长字符串处理耗尽资源 */
const MAX_TOKEN_LENGTH = 8192

/** uid 长度上限：平台 uid 通常为数字 ID 或 UUID，超长视为畸形载荷 */
const MAX_UID_LENGTH = 128

/** 脱敏摘要：仅输出前 8 位，避免 uid 进入日志被滥用 */
function uidPrefix(uid: string): string {
    return uid.slice(0, 8)
}

/** base64url 解码：非法长度快速拒绝，其余交由 Node 标准库 base64url 编码处理 */
function base64UrlDecode(value: string): string {
    if (value.length === 0 || value.length % 4 === 1) return ''
    return Buffer.from(value, 'base64url').toString('utf8')
}

/**
 * 从 JWT payload 提取候选 uid：兼容业务 ticket 的 uid 与 CloudBase access_token 的 sub/user_id。
 * 按 uid → sub → user_id 收集去重后的合法候选；不同字段取值不一致时依次交给 verifier（网关）复核，
 * 由网关返回的权威 uid 决定命中项，避免单一字段优先级导致合法令牌被误拒。
 */
function extractUidCandidates(payload: Record<string, unknown>): string[] {
    const candidates: string[] = []
    for (const key of ['uid', 'sub', 'user_id']) {
        const candidate = payload[key]
        if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > MAX_UID_LENGTH) continue
        if (!candidates.includes(candidate)) candidates.push(candidate)
    }
    return candidates
}

/** 解码 JWT payload 并收窄为普通对象；段数不对或 JSON 非法时返回 null */
function decodePayload(token: string): Record<string, unknown> | null {
    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) return null
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const raw = parts[1]
    if (raw === undefined) return null
    let parsed: unknown
    try {
        parsed = JSON.parse(base64UrlDecode(raw)) as unknown
    } catch {
        return null
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
}

/**
 * 校验 payload 的 exp 与 iat：两者必须为有限数，exp 未过期，iat 在近 7 天内且非未来。
 * 显式排除 Infinity，避免 1e400 被 JSON.parse 解析为无穷大而绕过过期校验。
 */
function readTimeWindow(payload: Record<string, unknown>, nowSeconds: number): TokenWindow | null {
    const exp = payload['exp']
    const iat = payload['iat']
    if (typeof exp !== 'number' || !Number.isFinite(exp)) return null
    if (typeof iat !== 'number' || !Number.isFinite(iat)) return null
    if (exp * 1000 <= nowSeconds * 1000) return null
    const age = nowSeconds - iat
    if (age > MAX_IAT_AGE_SECONDS || age < 0) return null
    const uids = extractUidCandidates(payload)
    if (uids.length === 0) return null
    return { uids, exp, iat }
}

/** 核验通过的令牌声明：uid 与时窗信息，供换票校验 iat 与密码变更时间 */
export interface VerifiedTokenClaims {
    readonly uid: string
    readonly exp: number
    readonly iat: number
}

/**
 * 核验访问令牌并返回令牌声明。
 * 流程：解码 payload → 校验 exp/iat → 校验 uid 长度 → 检查撤销 → 调用注入的 verifier 按 uid 平台核验。
 * 任何环节失败均返回 null，绝不降级信任本地解码值；AuthStorageError 原样上抛。
 */
export async function verifyAccessTokenClaims(
    token: string,
    verifier: UidVerifier,
    nowSeconds: number = Date.now() / 1000,
    checkRevocation?: RevocationCheck,
): Promise<VerifiedTokenClaims | null> {
    const payload = decodePayload(token)
    if (payload === null) return null
    const window = readTimeWindow(payload, nowSeconds)
    if (window === null) return null
    if (checkRevocation !== undefined && (await checkRevocation(token))) return null
    for (const candidate of window.uids) {
        try {
            const verified = await verifier(candidate, token)
            if (verified === candidate) return { uid: verified, exp: window.exp, iat: window.iat }
        } catch (error) {
            if (error instanceof AuthStorageError) throw error
        }
    }
    return null
}

/**
 * 核验访问令牌并返回可信 uid。
 * 任何环节失败均返回 null，绝不降级信任本地解码值。
 */
export async function verifyAccessToken(
    token: string,
    verifier: UidVerifier,
    nowSeconds: number = Date.now() / 1000,
    checkRevocation?: RevocationCheck,
): Promise<string | null> {
    const claims = await verifyAccessTokenClaims(token, verifier, nowSeconds, checkRevocation)
    return claims === null ? null : claims.uid
}

/** 生成可诊断的核验失败摘要：仅含 uid 前缀，供调用方写脱敏日志 */
export function rejectionSummary(uid: string): string {
    return `按 uid 核验未通过: uidPrefix=${uidPrefix(uid)}`
}
