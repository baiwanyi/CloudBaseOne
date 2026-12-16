/**
 * 管理面 uid 核验器：用长期密钥直查 CloudBase 用户，确认 jwt 携带的 uid 真实存在。
 * 复用约定：基于 cloudbaseone/sdk 的 CloudBaseApp，Node 专属方法沿用 Reflect 读取范式。
 * 关键约束：密钥缺失、用户不存在、返回 uid 不匹配、调用异常一律 fail-closed 返回 null。
 */
import { CloudBaseApp } from 'cloudbaseone/sdk'
import type { UidVerifier } from './verify'
import type { CloudBaseConfig } from 'cloudbaseone/sdk'

/** 从环境变量读取管理面配置；缺任意一项返回 null */
function readAdminConfig(): CloudBaseConfig | null {
    const env = process.env['CLOUDBASE_ENV_ID']?.trim()
    const secretId = process.env['CLOUDBASE_SECRET_ID']?.trim()
    const secretKey = process.env['CLOUDBASE_SECRET_KEY']?.trim()
    if (!env || !secretId || !secretKey) return null
    return { env, secretId, secretKey }
}

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 构造管理面 uid 核验器。
 * 优先用显式长期密钥构造独立实例（SCF 临时凭证通常无「用户管理」权限）；
 * 未配置密钥时返回恒 null 的核验器，绝不降级信任本地解码值。
 */
export function createAdminUidVerifier(config?: CloudBaseConfig): UidVerifier {
    const resolved = config ?? readAdminConfig()
    if (resolved === null) return async (): Promise<null> => null

    let app: CloudBaseApp
    try {
        app = CloudBaseApp.getInstance(resolved)
    } catch {
        return async (): Promise<null> => null
    }

    return async (uid): Promise<string | null> => {
        try {
            const auth: unknown = app.getAuth()
            if (!isRecord(auth) || !('getEndUserInfo' in auth)) return null
            const method: unknown = Reflect.get(auth, 'getEndUserInfo')
            if (typeof method !== 'function') return null
            const result: unknown = await Reflect.apply(method, auth, [uid])
            if (!isRecord(result)) return null
            const info: unknown = result['userInfo']
            if (!isRecord(info)) return null
            return info['uid'] === uid ? uid : null
        } catch {
            return null
        }
    }
}
