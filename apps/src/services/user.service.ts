/**
 * 用户与角色管理服务：封装管理面用户、角色与权限字典的 POST 端点。
 * 复用约定：统一走 @apps/utils 的 request 实例，自动附带 CSRF 请求头并解包 V4 响应。
 * 关键约束：用户角色分配复用 authService 的 ROLE_UPDATE；本服务不缓存会话权限，服务端逐次鉴权。
 */
import { request } from '@apps/utils'
import { AdminEndpoint } from '@packages/contracts'
import type {
    AdminUserItem,
    AdminUserListInput,
    AdminUserListResult,
    AdminUserUpdateInput,
    PermissionItem,
    RoleCreateInput,
    RoleItem,
    RolePermissionsInput,
    RoleUpdateInput,
} from '@packages/contracts'

function post<T>(path: string, body: object): Promise<T> {
    return request<T>(path, {
        method: 'POST',
        body: JSON.stringify(body),
    })
}

export const adminUserService = {
    list: (input: AdminUserListInput = {}): Promise<AdminUserListResult> =>
        post<AdminUserListResult>(AdminEndpoint.USER_LIST, input),

    detail: (uid: string): Promise<AdminUserItem> =>
        post<AdminUserItem>(AdminEndpoint.USER_DETAIL, { uid }),

    update: (input: AdminUserUpdateInput): Promise<AdminUserItem> =>
        post<AdminUserItem>(AdminEndpoint.USER_UPDATE, input),

    remove: (uid: string): Promise<{ ok: boolean }> =>
        post<{ ok: boolean }>(AdminEndpoint.USER_DELETE, { uid }),
}

export const adminRoleService = {
    list: (): Promise<RoleItem[]> =>
        post<RoleItem[]>(AdminEndpoint.ROLE_LIST, {}),

    create: (input: RoleCreateInput): Promise<RoleItem> =>
        post<RoleItem>(AdminEndpoint.ROLE_CREATE, input),

    update: (input: RoleUpdateInput): Promise<RoleItem> =>
        post<RoleItem>(AdminEndpoint.ROLE_UPDATE, input),

    remove: (key: string): Promise<{ ok: boolean }> =>
        post<{ ok: boolean }>(AdminEndpoint.ROLE_DELETE, { key }),

    assignPermissions: (input: RolePermissionsInput): Promise<RolePermissionsInput> =>
        post<RolePermissionsInput>(AdminEndpoint.ROLE_PERMISSIONS, input),

    permissions: (): Promise<PermissionItem[]> =>
        post<PermissionItem[]>(AdminEndpoint.PERMISSION_LIST, {}),
}
