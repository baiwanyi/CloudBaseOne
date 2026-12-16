/**
 * CloudBase 管理面用户信息查询：按 uid 经 Node 端 getEndUserInfo 读取用户资料。
 * 复用约定：基于 cloudbaseone/sdk 的 CloudBaseApp，Node 专属方法沿用 Reflect 读取范式。
 * 关键约束：密钥缺失或调用异常返回 null，不输出任何敏感字段；只返回收窄后的资料。
 */
import { CloudBaseApp } from 'cloudbaseone/sdk'
import type { CloudBaseConfig } from 'cloudbaseone/sdk'

/** 收窄后的用户资料 */
export interface EndUserProfile {
    uid: string
    email: string
    nickname: string
    avatar: string
}

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 从环境变量读取管理面配置；缺任意一项返回 null */
function readAdminConfig(): CloudBaseConfig | null {
    const env = process.env['CLOUDBASE_ENV_ID']?.trim()
    const secretId = process.env['CLOUDBASE_SECRET_ID']?.trim()
    const secretKey = process.env['CLOUDBASE_SECRET_KEY']?.trim()
    if (!env || !secretId || !secretKey) return null
    return { env, secretId, secretKey }
}

/** 读取首个非空字符串字段 */
function readString(info: Record<string, unknown>, keys: readonly string[]): string {
    for (const key of keys) {
        const value = info[key]
        if (typeof value === 'string' && value.length > 0) return value
    }
    return ''
}

/**
 * 创建管理面用户资料查询器。
 * 优先用显式长期密钥构造独立实例；未配置密钥时返回恒 null 的查询器，不降级信任。
 */
export function createEndUserProfileLookup(
    config?: CloudBaseConfig,
): (uid: string) => Promise<EndUserProfile | null> {
    const resolved = config ?? readAdminConfig()
    if (resolved === null) return async (): Promise<null> => null

    let app: CloudBaseApp
    try {
        app = CloudBaseApp.getInstance(resolved)
    } catch {
        return async (): Promise<null> => null
    }

    return async (uid): Promise<EndUserProfile | null> => {
        try {
            const auth: unknown = app.getAuth()
            if (!isRecord(auth) || !('getEndUserInfo' in auth)) return null
            const method: unknown = Reflect.get(auth, 'getEndUserInfo')
            if (typeof method !== 'function') return null
            const result: unknown = await Reflect.apply(method, auth, [uid])
            if (!isRecord(result)) return null
            const info: unknown = result['userInfo']
            if (!isRecord(info)) return null
            const resolvedUid = readString(info, ['uid'])
            if (resolvedUid !== uid) return null
            return {
                uid: resolvedUid,
                email: readString(info, ['email']),
                nickname: readString(info, ['nickname', 'nickName', 'name']),
                avatar: readString(info, ['avatar', 'avatarUrl', 'picture']),
            }
        } catch {
            return null
        }
    }
}
