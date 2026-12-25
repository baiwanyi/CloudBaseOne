/**
 * 用户与角色管理数据访问：经 CloudBase PG RPC 读写 cbos 认证域，并对返回 JSON 做白名单收窄。
 * 复用约定：与 pg-directory 共用 GATEWAY 接入模式和 service_role API Key，业务端点只依赖 AdminDirectory 接口。
 * 关键约束：不暴露密码哈希、票据与会话字段；RPC 异常上抛由路由层归一，角色权限合法性由数据库校验。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import type {
    AdminUserItem,
    AdminUserListResult,
    AdminUserUpdateInput,
    PermissionItem,
    RoleCreateInput,
    RoleItem,
    RolePermissionsInput,
    RoleUpdateInput,
} from '@packages/contracts'
import type { AuthFunctionConfig } from './config'

/** 管理面用户与角色数据访问接口，便于纯逻辑测试注入假实现 */
export interface AdminDirectory {
    listUsers(input: { keyword: string; limit: number; offset: number }): Promise<AdminUserListResult>
    findUser(uid: string): Promise<AdminUserItem | null>
    updateUser(input: AdminUserUpdateInput): Promise<AdminUserItem | null>
    /** 删除成功返回 true；最后一个管理员受数据库保护返回 false */
    deleteUser(uid: string): Promise<boolean>
    listRoles(): Promise<RoleItem[]>
    /** 角色已存在返回 null */
    createRole(input: RoleCreateInput): Promise<RoleItem | null>
    updateRole(input: RoleUpdateInput): Promise<RoleItem | null>
    /** 删除成功返回 true；内置角色或仍有用户绑定返回 false */
    deleteRole(key: string): Promise<boolean>
    /** 覆盖角色权限：成功返回结果，角色不存在返回 null */
    setRolePermissions(input: RolePermissionsInput): Promise<RolePermissionsInput | null>
    listPermissions(): Promise<PermissionItem[]>
}

let sharedDirectory: AdminDirectory | null = null

/** 读取字符串字段，非字符串返回空串 */
function readString(value: unknown): string {
    return typeof value === 'string' ? value : ''
}

/** 读取毫秒时间戳字段，非有限数字返回 0 */
function readTimestampMs(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** 收窄权限码数组：过滤非字符串元素 */
function readPermissionKeys(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/** 收窄管理面用户 DTO；缺少 uid 视为无效记录 */
function parseAdminUser(raw: unknown): AdminUserItem | null {
    if (!isRecord(raw)) return null
    const uid = readString(raw['uid'])
    if (uid.length === 0) return null
    const role = raw['role']
    return {
        uid,
        email: readString(raw['email']),
        nickname: readString(raw['nickname']),
        avatar: readString(raw['avatar']),
        phone: readString(raw['phone']),
        role: typeof role === 'string' && role.length > 0 ? role : null,
        createdAt: readTimestampMs(raw['createdAt']),
        updatedAt: readTimestampMs(raw['updatedAt']),
    }
}

/** 收窄角色 DTO；缺少 key 视为无效记录 */
function parseRole(raw: unknown): RoleItem | null {
    if (!isRecord(raw)) return null
    const key = readString(raw['key'])
    if (key.length === 0) return null
    return {
        key,
        name: readString(raw['name']),
        description: readString(raw['description']),
        permissions: readPermissionKeys(raw['permissions']),
        userCount: typeof raw['userCount'] === 'number' && Number.isFinite(raw['userCount']) ? raw['userCount'] : 0,
        createdAt: readTimestampMs(raw['createdAt']),
        updatedAt: readTimestampMs(raw['updatedAt']),
    }
}

/** 收窄权限字典项；缺少 key 视为无效记录 */
function parsePermission(raw: unknown): PermissionItem | null {
    if (!isRecord(raw)) return null
    const key = readString(raw['key'])
    if (key.length === 0) return null
    return { key, name: readString(raw['name']), module: readString(raw['module']) }
}

/** 收窄对象数组：过滤无效元素 */
function parseArray<T>(raw: unknown, parser: (item: unknown) => T | null): T[] {
    return Array.isArray(raw) ? raw.map(parser).filter((item): item is T => item !== null) : []
}

/** 基于 CloudBase PG RPC 构造管理面数据访问器 */
function createRdbAdminDirectory(config: AuthFunctionConfig): AdminDirectory {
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
        listUsers: async ({ keyword, limit, offset }) => {
            const data = await callRpc('auth_admin_user_list', {
                p_keyword: keyword,
                p_limit: limit,
                p_offset: offset,
            })
            if (!isRecord(data)) return { list: [], total: 0, page: Math.floor(offset / limit) + 1, pageSize: limit }
            const total = typeof data['total'] === 'number' && Number.isFinite(data['total']) ? data['total'] : 0
            return {
                list: parseArray(data['list'], parseAdminUser),
                total,
                page: Math.floor(offset / limit) + 1,
                pageSize: limit,
            }
        },
        findUser: async (uid) => {
            const data = await callRpc('auth_admin_user_list', { p_keyword: uid, p_limit: 20, p_offset: 0 })
            if (!isRecord(data)) return null
            return parseArray(data['list'], parseAdminUser).find((item) => item.uid === uid) ?? null
        },
        updateUser: async (input) => {
            const data = await callRpc('auth_admin_user_update', {
                p_uid: input.uid,
                p_email: input.email ?? null,
                p_nickname: input.nickname ?? null,
                p_avatar: input.avatar ?? null,
                p_phone: input.phone ?? null,
            })
            return parseAdminUser(data)
        },
        deleteUser: async (uid) => {
            const data = await callRpc('auth_admin_user_delete', { p_uid: uid })
            return isRecord(data) && readString(data['uid']) === uid
        },
        listRoles: async () => parseArray(await callRpc('auth_admin_role_list'), parseRole),
        createRole: async (input) => {
            const data = await callRpc('auth_admin_role_create', {
                p_key: input.key,
                p_name: input.name,
                p_description: input.description ?? '',
                p_permissions: input.permissionKeys ?? [],
            })
            return parseRole(data)
        },
        updateRole: async (input) => {
            const data = await callRpc('auth_admin_role_update', {
                p_key: input.key,
                p_name: input.name,
                p_description: input.description ?? null,
            })
            return parseRole(data)
        },
        deleteRole: async (key) => {
            const data = await callRpc('auth_admin_role_delete', { p_key: key })
            return isRecord(data) && readString(data['key']) === key
        },
        setRolePermissions: async (input) => {
            const data = await callRpc('auth_admin_role_set_permissions', {
                p_key: input.roleKey,
                p_permissions: input.permissionKeys,
            })
            if (!isRecord(data)) return null
            return {
                roleKey: readString(data['roleKey']),
                permissionKeys: readPermissionKeys(data['permissions']),
            }
        },
        listPermissions: async () => parseArray(await callRpc('auth_admin_permission_list'), parsePermission),
    }
}

/** 获取共享的管理面数据访问器；首次调用时创建 RDB 访问器 */
export function getAdminDirectory(config: AuthFunctionConfig): AdminDirectory {
    if (sharedDirectory === null) sharedDirectory = createRdbAdminDirectory(config)
    return sharedDirectory
}
