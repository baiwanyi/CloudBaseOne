/**
 * 权限码与 3 角色矩阵：集中声明基座 {module}:{action} 权限码与固定角色权限。
 * 复用约定：前端菜单/路由守卫、云函数守卫与数据库角色权限计算共用同一矩阵，禁止业务代码内联权限字符串。
 * 关键约束：权限码值为稳定键，一经下发不得改名；角色为 3 个固定 code，不提供自定义角色。
 */
import type { RoleCode } from '@packages/shared-types/roles'

/** 基座权限码常量：全部采用 {module}:{action} 命名 */
export const PermissionCode = {
    CONFIG_MANAGE: 'config:manage',
    CONTENT_READ: 'content:read',
    CONTENT_UPDATE: 'content:update',
    SITE_READ: 'site:read',
    SITE_UPDATE: 'site:update',
    SYSTEM_LOG: 'system:log',
    SYSTEM_USER: 'system:user',
    SYSTEM_ROLE: 'system:role',
    SNAPSHOT_MANAGE: 'snapshot:manage',
    FILE_MANAGE: 'file:manage',
    API_MANAGE: 'api:manage',
} as const

export type PermissionCodeValue = (typeof PermissionCode)[keyof typeof PermissionCode]

/** 全部权限码清单：作为 platform_admin/tenant_owner 全量与本契约唯一校验基线 */
export const ALL_PERMISSIONS: readonly PermissionCodeValue[] = Object.values(PermissionCode)

/** 3 角色权限矩阵：基座固定角色权限口径 */
export const ROLE_PERMISSION_MATRIX: Readonly<Record<RoleCode, readonly PermissionCodeValue[]>> = {
    platform_admin: ALL_PERMISSIONS,
    tenant_owner: ALL_PERMISSIONS,
    support: [PermissionCode.SYSTEM_LOG],
}

/** 读取指定角色的权限码集合 */
export function getRolePermissions(role: RoleCode): readonly PermissionCodeValue[] {
    return ROLE_PERMISSION_MATRIX[role]
}
