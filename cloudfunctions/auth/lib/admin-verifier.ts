/**
 * 网关令牌核验与资料缓存：用用户 access_token 调 CloudBase Auth 网关校验身份，并暂存资料供建号使用。
 * 复用约定：仅依赖全局 fetch；核验输出 uid 必须与令牌解码 uid 一致，资料缓存按 uid 限额保存。
 * 关键约束：非 2xx、结构异常、uid 不一致或网络异常一律 fail-closed 返回 null；不记录或泄露令牌。
 */
import { createTtlCache, isRecord } from 'cloudfunctionone/runtime/middleware'
import type { UidVerifier } from './verify'

/** 网关返回的用户资料（白名单字段）；updatedAt 仅在网关提供时非空 */
export interface VerifiedProfile {
    email: string
    nickname: string
    avatar: string
    updatedAt: number | null
}

/** 资料缓存上限：云函数实例内仅保留最近登录的少量用户，避免无界增长 */
const MAX_PROFILE_CACHE = 200
const VERIFY_TIMEOUT_MS = 10_000
/** 资料缓存有效期：与会话最大 TTL（30 天）对齐，实例内不做短周期淘汰 */
const PROFILE_CACHE_TTL_MS = 30 * 24 * 3600 * 1000

const profileCache = createTtlCache<VerifiedProfile>(PROFILE_CACHE_TTL_MS, { maxEntries: MAX_PROFILE_CACHE })

/** 依次读取首个非空字符串字段 */
function readFirstString(record: Record<string, unknown>, keys: readonly string[]): string {
    for (const key of keys) {
        const value: unknown = Reflect.get(record, key)
        if (typeof value === 'string' && value.trim().length > 0) return value.trim()
    }
    return ''
}

/** 解析网关用户资料更新时间：兼容 ISO 字符串与秒/毫秒时间戳，缺失返回 null */
function readUpdatedAt(record: Record<string, unknown>): number | null {
    for (const key of ['password_changed_at', 'updated_at', 'updatedAt']) {
        const value = Reflect.get(record, key)
        if (typeof value === 'string') {
            const parsed = Date.parse(value)
            if (Number.isFinite(parsed)) return parsed
        } else if (typeof value === 'number' && Number.isFinite(value)) {
            return value < 1e12 ? value * 1000 : value
        }
    }
    return null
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
        updatedAt: readUpdatedAt(body),
    }
}

/** 记录最近核验通过的用户资料，超过上限时由 TTL 缓存按 LRU 淘汰 */
export function rememberProfile(uid: string, profile: VerifiedProfile): void {
    profileCache.set(uid, profile)
}

/** 读取最近一次网关核验缓存的用户资料（未命中返回 null） */
export function readVerifiedProfile(uid: string): VerifiedProfile | null {
    const cached = profileCache.read(uid)
    return cached.hit ? cached.fresh : null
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
