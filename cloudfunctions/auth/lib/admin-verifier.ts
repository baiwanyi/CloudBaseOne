/**
 * 网关令牌核验与资料缓存：用用户 access_token 调 CloudBase Auth 网关校验身份，并暂存资料供建号使用。
 * 复用约定：仅依赖全局 fetch；核验输出 uid 必须与令牌解码 uid 一致，资料缓存按 uid 限额保存。
 * 关键约束：非 2xx、结构异常、uid 不一致或网络异常一律 fail-closed 返回 null；不记录或泄露令牌。
 */
import type { UidVerifier } from './verify'

/** 网关返回的用户资料（白名单字段） */
export interface VerifiedProfile {
    email: string
    nickname: string
    avatar: string
}

/** 资料缓存上限：云函数实例内仅保留最近登录的少量用户，避免无界增长 */
const MAX_PROFILE_CACHE = 200
const VERIFY_TIMEOUT_MS = 10_000

const profileCache = new Map<string, VerifiedProfile>()

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 依次读取首个非空字符串字段 */
function readFirstString(record: Record<string, unknown>, keys: readonly string[]): string {
    for (const key of keys) {
        const value: unknown = Reflect.get(record, key)
        if (typeof value === 'string' && value.trim().length > 0) return value.trim()
    }
    return ''
}

/**
 * 解析网关 /auth/v1/user/me 响应。
 * 校验响应 uid（sub/user_id/uid/id）必须与解码得到的 uid 严格一致后，返回白名单资料。
 */
export function parseGatewayUser(body: unknown, expectedUid: string): VerifiedProfile | null {
    if (!isRecord(body)) return null
    const uid = readFirstString(body, ['sub', 'user_id', 'uid', 'id'])
    if (uid.length === 0 || uid !== expectedUid) return null
    return {
        email: readFirstString(body, ['email']),
        nickname: readFirstString(body, ['name', 'nickname', 'username']),
        avatar: readFirstString(body, ['picture', 'avatar_url', 'avatar']),
    }
}

/** 记录最近核验通过的用户资料，超过上限时淘汰最早条目 */
function rememberProfile(uid: string, profile: VerifiedProfile): void {
    profileCache.delete(uid)
    if (profileCache.size >= MAX_PROFILE_CACHE) {
        const oldest = profileCache.keys().next().value
        if (oldest !== undefined) profileCache.delete(oldest)
    }
    profileCache.set(uid, profile)
}

/** 读取最近一次网关核验缓存的用户资料（未命中返回 null） */
export function readVerifiedProfile(uid: string): VerifiedProfile | null {
    return profileCache.get(uid) ?? null
}

/**
 * 构造网关令牌核验器：以用户 access_token 调 /auth/v1/user/me。
 * 网关对令牌签名、有效期与用户状态做权威校验；任一异常返回 null。
 */
export function createGatewayTokenVerifier(envId: string): UidVerifier {
    const endpoint = `https://${envId}.api.tcloudbasegateway.com/auth/v1/user/me?client_id=${encodeURIComponent(envId)}`
    return async (uid, token): Promise<string | null> => {
        try {
            const response = await fetch(endpoint, {
                method: 'GET',
                headers: {
                    Authorization: `Bearer ${token}`,
                    Accept: 'application/json',
                },
                signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
            })
            if (!response.ok) return null
            const body: unknown = await response.json()
            const profile = parseGatewayUser(body, uid)
            if (profile === null) return null
            rememberProfile(uid, profile)
            return uid
        } catch {
            return null
        }
    }
}
