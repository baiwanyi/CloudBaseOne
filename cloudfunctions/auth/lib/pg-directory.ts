/**
 * 用户目录的 CloudBase PG 接入：经 app.rdb() + service 角色 API Key 调用 public 下的 RPC 封装访问 cms 表。
 * 复用约定：CloudBaseApp 模块级单例复用 SDK 实例；语义化 RPC 由 database/migrations 0002/0003 提供。
 * 关键约束：不依赖 TCP 连接串（共享 PG 不暴露 TCP）；RPC 返回错误或资料缺失即抛错，由目录层统一降级告警。
 */
import { CloudBaseApp } from 'cloudfunctionone/sdk'
import { createEndUserProfileLookup } from './cloud-user-info'
import { createUserDirectory, type UserDirectory, type UserDirectoryStore } from './user-directory'
import type { AuthFunctionConfig } from './config'

let sharedDirectory: UserDirectory | null = null

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 读取字符串字段，非字符串返回空串 */
function readString(value: unknown): string {
    return typeof value === 'string' ? value : ''
}

/** 基于 RDB RPC 构造用户目录数据访问器 */
function createRdbStore(config: AuthFunctionConfig): UserDirectoryStore {
    const app = CloudBaseApp.getInstance({
        env: config.envId,
        ...(config.region === null ? {} : { region: config.region }),
        accessKey: config.apiKey,
    })
    const db = app.raw.rdb()
    const callRpc = async (fn: string, args: Record<string, unknown> = {}): Promise<unknown> => {
        const result: unknown = await db.rpc(fn, args)
        if (!isRecord(result)) throw new Error(`RPC ${fn} 响应格式错误`)
        const error: unknown = result['error']
        if (error !== undefined && error !== null) {
            const message = isRecord(error) ? readString(error['message']) : ''
            throw new Error(message.length > 0 ? message : `RPC ${fn} 调用失败`)
        }
        return result['data']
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
    }
}

/** 获取共享的用户目录实例；首次调用时创建 RDB 访问器并注入令牌资料查询 */
export function getPgUserDirectory(config: AuthFunctionConfig): UserDirectory {
    if (sharedDirectory === null) {
        sharedDirectory = createUserDirectory(createRdbStore(config), createEndUserProfileLookup())
    }
    return sharedDirectory
}
