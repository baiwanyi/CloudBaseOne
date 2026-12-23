/**
 * 用户目录的 CloudBase PG 接入：经 app.rdb() + service 角色 API Key 调用 public 下的 RPC 封装访问 cms 表。
 * 复用约定：CloudBaseApp 模块级单例复用 SDK 实例；语义化 RPC 由 packages/database/migrations 0002/0003 提供。
 * 关键约束：不依赖 TCP 连接串（共享 PG 不暴露 TCP）；RPC 返回错误或资料缺失即抛错，由目录层统一降级告警；SDK 显式使用 GATEWAY 接入模式，避免 v4 在 CLOUD_API 下对 API Key 本地验签失败。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { createEndUserProfileLookup } from './cloud-user-info'
import { createUserDirectory, type UserDirectory, type UserDirectoryStore } from './user-directory'
import type { AuthFunctionConfig } from './config'

let sharedDirectory: UserDirectory | null = null

/** 读取字符串字段，非字符串返回空串 */
function readString(value: unknown): string {
    return typeof value === 'string' ? value : ''
}

/** 解析时间戳为毫秒数：兼容数字与数字/ISO 字符串，缺失或非法返回 null */
function readTimestampMs(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value !== 'string' || value.trim().length === 0) return null
    const numeric = Number(value)
    if (Number.isFinite(numeric)) return numeric
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : null
}

/** 基于 RDB RPC 构造用户目录数据访问器 */
function createRdbStore(config: AuthFunctionConfig): UserDirectoryStore {
    const app = CloudBaseApp.getInstance({
        env: config.envId,
        ...(config.region === null ? {} : { region: config.region }),
        accessKey: config.apiKey,
        endPointMode: 'GATEWAY',
    })
    const rdb = new RdbService(app)
    const callRpc = async (fn: string, args: Record<string, unknown> = {}): Promise<unknown> => {
        const response = await rdb.rpc<unknown>(fn, args)
        if (response.error !== null) {
            const message = response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`
            throw new Error(message)
        }
        return response.data
    }

    return {
        readUser: async (uid) => {
            const data = await callRpc('auth_dir_user_record', { p_uid: uid })
            if (!isRecord(data)) return null
            const roleKey: unknown = data['role_key']
            return {
                roleKey: typeof roleKey === 'string' && roleKey.length > 0 ? roleKey : null,
                email: readString(data['email']),
                nickname: readString(data['nickname']),
                avatar: readString(data['avatar']),
                passwordChangedAt: readTimestampMs(data['password_changed_at']),
            }
        },
        listPermissionKeys: () => callRpc('auth_dir_permission_keys'),
        readRolePermissions: (roleKey) => callRpc('auth_dir_role_permissions', { p_role: roleKey }),
        upsertUser: async (input) => {
            const data = await callRpc('auth_dir_ensure_user', {
                p_uid: input.uid,
                p_email: input.email,
                p_nickname: input.nickname,
                p_avatar: input.avatar,
            })
            if (!isRecord(data) || data['uid'] !== input.uid) {
                throw new Error('用户资料写入未返回对应用户标识')
            }
        },
        markPasswordChanged: async (uid) => {
            const data = await callRpc('auth_dir_mark_password_changed', { p_uid: uid })
            const changedAt = isRecord(data) ? readTimestampMs(data['password_changed_at']) : null
            if (!isRecord(data) || data['uid'] !== uid || changedAt === null) {
                throw new Error('密码变更时间写入未返回有效结果')
            }
            return changedAt
        },
        updateUserRole: async (uid, role) => {
            const data = await callRpc('auth_dir_update_user_role', { p_uid: uid, p_role: role })
            if (!isRecord(data)) return null
            const updatedUid = readString(data['uid'])
            const roleKey = readString(data['role_key'])
            if (updatedUid.length === 0 || updatedUid !== uid || roleKey.length === 0) return null
            return { uid: updatedUid, roleKey }
        },
    }
}

/** 获取共享的用户目录实例；首次调用时创建 RDB 访问器并注入令牌资料查询 */
export function getPgUserDirectory(config: AuthFunctionConfig): UserDirectory {
    if (sharedDirectory === null) {
        sharedDirectory = createUserDirectory(createRdbStore(config), createEndUserProfileLookup())
    }
    return sharedDirectory
}
