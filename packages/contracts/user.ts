/**
 * 用户与角色管理契约：定义管理面用户、角色与权限字典的请求和响应 DTO。
 * 复用约定：前后端统一从 @packages/contracts 导入，字段经服务端白名单装配后下发。
 * 关键约束：角色分配固定为 tenant_users 的 3 角色字典（AdminEndpoint.ROLE_ASSIGN）；本契约不含密码哈希、令牌或内部审计字段。
 */

/** 管理面用户白名单 DTO */
export interface AdminUserItem {
    uid: string
    email: string
    nickname: string
    avatar: string
    phone: string
    role: string | null
    createdAt: number
    updatedAt: number
}

/** 用户分页查询入参 */
export interface AdminUserListInput {
    page?: number
    pageSize?: number
    keyword?: string
}

/** 用户分页查询结果 */
export interface AdminUserListResult {
    list: AdminUserItem[]
    total: number
    page: number
    pageSize: number
}

/** 用户资料更新入参：仅允许白名单字段，角色变更走独立端点 */
export interface AdminUserUpdateInput {
    uid: string
    email?: string
    nickname?: string
    avatar?: string
    phone?: string
}

/** 角色管理项：permissions 为内联权限码数组 */
export interface RoleItem {
    key: string
    name: string
    description: string
    permissions: string[]
    userCount: number
    createdAt: number
    updatedAt: number
}

/** 角色创建入参 */
export interface RoleCreateInput {
    key: string
    name: string
    description?: string
    permissionKeys?: string[]
}

/** 角色资料更新入参：key 为主键不可变更 */
export interface RoleUpdateInput {
    key: string
    name: string
    description?: string
}

/** 角色权限覆盖入参 */
export interface RolePermissionsInput {
    roleKey: string
    permissionKeys: string[]
}

/** 权限字典项 */
export interface PermissionItem {
    key: string
    name: string
    module: string
}
