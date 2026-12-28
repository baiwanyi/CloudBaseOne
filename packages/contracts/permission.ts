/**
 * 权限码与 6 角色矩阵：集中声明基座 {module}:{action} 权限码与固定角色基础权限，并合并业务权限扩展。
 * 复用约定：前端菜单/路由守卫、云函数守卫与数据库角色权限计算共用同一矩阵，禁止业务代码内联权限字符串；
 * 业务权限码与角色增量放在业务项目 modules/mall/shared/cloudbase/permission-business.ts，经 @business-permission 合并。
 * 关键约束：权限码值为稳定键，一经下发不得改名；角色为 6 个固定 code 不提供自定义角色；
 * 基座仓解析到空扩展桩，业务项目解析到业务扩展文件，两处禁止互相写入对端权限。
 */
import type { RoleCode } from '@packages/shared-types/roles'
import { BUSINESS_PERMISSION_CODE, BUSINESS_ROLE_PERMISSION_ADDITIONS } from '@business-permission'

/** 基座权限码常量：全部采用 {module}:{action} 命名 */
const BASE_PERMISSION_CODE = {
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
} as const

/** 完整权限码表：基座权限 + 业务扩展权限 */
export const PermissionCode = { ...BASE_PERMISSION_CODE, ...BUSINESS_PERMISSION_CODE } as const

export type PermissionCodeValue = (typeof PermissionCode)[keyof typeof PermissionCode]

/** 全部权限码清单：作为 platform_admin/tenant_owner 全量与本契约唯一校验基线 */
export const ALL_PERMISSIONS: readonly PermissionCodeValue[] = Object.values(PermissionCode)

/** 基座 6 角色基础权限（业务角色增量由 @business-permission 提供） */
const BASE_ROLE_PERMISSION_MATRIX: Readonly<Record<RoleCode, readonly PermissionCodeValue[]>> = {
    platform_admin: ALL_PERMISSIONS,
    tenant_owner: ALL_PERMISSIONS,
    store_manager: [
        PermissionCode.CONTENT_READ,
        PermissionCode.CONTENT_UPDATE,
        PermissionCode.SITE_READ,
        PermissionCode.SITE_UPDATE,
        PermissionCode.FILE_MANAGE,
    ],
    cashier: [],
    finance: [],
    support: [PermissionCode.SYSTEM_LOG],
}

/** 合并基座角色权限与业务扩展增量 */
function mergeRolePermissions(role: RoleCode): readonly PermissionCodeValue[] {
    return [...BASE_ROLE_PERMISSION_MATRIX[role], ...(BUSINESS_ROLE_PERMISSION_ADDITIONS[role] ?? [])]
}

/** 6 角色权限矩阵：基座基础权限与业务扩展合并后的最终口径 */
export const ROLE_PERMISSION_MATRIX: Readonly<Record<RoleCode, readonly PermissionCodeValue[]>> = {
    platform_admin: ALL_PERMISSIONS,
    tenant_owner: ALL_PERMISSIONS,
    store_manager: mergeRolePermissions('store_manager'),
    cashier: mergeRolePermissions('cashier'),
    finance: mergeRolePermissions('finance'),
    support: mergeRolePermissions('support'),
}

/** 读取指定角色的权限码集合 */
export function getRolePermissions(role: RoleCode): readonly PermissionCodeValue[] {
    return ROLE_PERMISSION_MATRIX[role]
}
