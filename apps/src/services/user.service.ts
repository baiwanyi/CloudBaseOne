/**
 * 用户与角色管理服务：封装租户用户、固定角色矩阵与角色分配端点。
 * 复用约定：统一走 @apps/utils 的 request 实例（自动附加 Bearer 令牌并解包 V4 响应）；
 * 关键约束：租户用户字段经白名单映射为界面模型；角色为固定 6 角色矩阵，不提供创建/删除/权限覆盖。
 */
import { request } from '@apps/utils'
import { AdminEndpoint } from '@packages/contracts'
import type {
    AdminUserItem,
    AdminUserListInput,
    AdminUserListResult,
    AdminUserUpdateInput,
    PermissionItem,
    RoleItem,
} from '@packages/contracts'

interface TenantUserRaw {
    readonly uid: string
    readonly userName: string
    readonly roleCode: string
    readonly status: string
    readonly createdAt: number
    readonly updatedAt: number
}

interface TenantUserListRaw {
    readonly total: number
    readonly list: TenantUserRaw[]
    readonly page: number
    readonly pageSize: number
}

interface RoleMatrixRaw {
    readonly roles: Array<{ readonly code: string; readonly name: string; readonly permissions: string[] }>
}

function post<T>(path: string, body: object): Promise<T> {
    return request<T>(path, { method: 'POST', body: JSON.stringify(body) })
}

function toUserItem(raw: TenantUserRaw): AdminUserItem {
    return {
        uid: raw.uid,
        email: '',
        nickname: raw.userName,
        avatar: '',
        phone: '',
        role: raw.roleCode,
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt,
    }
}

function toRoleItem(raw: { code: string; name: string; permissions: string[] }): RoleItem {
    return {
        key: raw.code,
        name: raw.name,
        description: '',
        permissions: raw.permissions,
        userCount: 0,
        createdAt: 0,
        updatedAt: 0,
    }
}

export const adminUserService = {
    list: async (input: AdminUserListInput = {}): Promise<AdminUserListResult> => {
        const raw = await post<TenantUserListRaw>(AdminEndpoint.TENANT_USER_LIST, input)
        return { list: raw.list.map(toUserItem), total: raw.total, page: raw.page, pageSize: raw.pageSize }
    },

    detail: async (uid: string): Promise<AdminUserItem> => {
        const result = await adminUserService.list({ keyword: uid, page: 1, pageSize: 20 })
        const found = result.list.find((item) => item.uid === uid)
        if (found === undefined) throw new Error('用户不存在')
        return found
    },

    update: async (input: AdminUserUpdateInput): Promise<AdminUserItem> => {
        const raw = await post<TenantUserRaw>(AdminEndpoint.TENANT_USER_UPDATE, {
            uid: input.uid,
            ...(input.nickname === undefined ? {} : { userName: input.nickname }),
        })
        return toUserItem(raw)
    },

    remove: async (uid: string): Promise<{ ok: boolean }> => {
        await post<unknown>(AdminEndpoint.TENANT_USER_DISABLE, { uid })
        return { ok: true }
    },

    assignRole: (uid: string, roleCode: string): Promise<{ uid: string; role: string }> =>
        post<{ uid: string; roleCode: string }>(AdminEndpoint.ROLE_ASSIGN, {
            uid,
            roleCode,
            storeIds: [],
        }).then((raw) => ({ uid: raw.uid, role: raw.roleCode })),
}

export const adminRoleService = {
    /** 固定 6 角色矩阵（只读） */
    matrix: async (): Promise<Array<{ key: string; name: string; permissions: readonly string[] }>> => {
        const raw = await post<RoleMatrixRaw>(AdminEndpoint.ROLE_MATRIX, {})
        return raw.roles.map((role) => ({ key: role.code, name: role.name, permissions: role.permissions }))
    },

    list: async (): Promise<RoleItem[]> => {
        const raw = await post<RoleMatrixRaw>(AdminEndpoint.ROLE_MATRIX, {})
        return raw.roles.map(toRoleItem)
    },

    /** 权限字典：由固定角色矩阵合并去重生成，仅用于界面展示 */
    permissions: async (): Promise<PermissionItem[]> => {
        const roles = await adminRoleService.matrix()
        const keys = new Set<string>()
        for (const role of roles) for (const permission of role.permissions) keys.add(permission)
        return Array.from(keys)
            .sort((left, right) => left.localeCompare(right))
            .map((key) => ({ key, name: key, module: key.split(':')[0] ?? 'system' }))
    },
}
