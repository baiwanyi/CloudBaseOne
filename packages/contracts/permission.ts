/**
 * 权限码与 6 角色矩阵：集中声明 {module}:{action} 权限码与固定角色权限矩阵。
 * 复用约定：前端菜单/路由守卫、云函数守卫与数据库种子共用同一矩阵，禁止业务代码内联权限字符串；
 * 关键约束：权限码值为稳定键，一经下发不得改名；矩阵须与 packages/database/seeds/0001_auth_seed.sql、
 * packages/database/migrations/0049_role_matrix.sql 同步，角色为 6 个固定 code 不提供自定义角色。
 */
import type { RoleCode } from '@packages/shared-types/roles'

/** 权限码常量：全部采用 {module}:{action} 命名 */
export const PermissionCode = {
    CONFIG_MANAGE: 'config:manage',
    COUPON_READ: 'coupon:read',
    COUPON_MANAGE: 'coupon:manage',
    PROMOTION_READ: 'promotion:read',
    PROMOTION_MANAGE: 'promotion:manage',
    DASHBOARD_READ: 'dashboard:read',
    CREDIT_READ: 'credit:read',
    CREDIT_MANAGE: 'credit:manage',
    CONTENT_READ: 'content:read',
    CONTENT_UPDATE: 'content:update',
    SITE_READ: 'site:read',
    SITE_UPDATE: 'site:update',
    SYSTEM_LOG: 'system:log',
    SYSTEM_USER: 'system:user',
    SYSTEM_ROLE: 'system:role',
    SNAPSHOT_MANAGE: 'snapshot:manage',
    PRODUCT_READ: 'product:read',
    PRODUCT_UPDATE: 'product:update',
    ORDER_READ: 'order:read',
    ORDER_UPDATE: 'order:update',
    PAYMENT_READ: 'payment:read',
    PAYMENT_UPDATE: 'payment:update',
    SCENE_READ: 'scene:read',
    SCENE_UPDATE: 'scene:update',
    AGENT_READ: 'agent:read',
    AGENT_UPDATE: 'agent:update',
    MEMBER_READ: 'member:read',
    MEMBER_UPDATE: 'member:update',
    STOCK_READ: 'stock:read',
    STOCK_UPDATE: 'stock:update',
    NOTIFY_READ: 'notify:read',
    NOTIFY_UPDATE: 'notify:update',
    LOGISTICS_READ: 'logistics:read',
    LOGISTICS_UPDATE: 'logistics:update',
    FILE_MANAGE: 'file:manage',
} as const

export type PermissionCodeValue = (typeof PermissionCode)[keyof typeof PermissionCode]

/** 全部权限码清单：作为 admin 全量与本契约唯一校验基线 */
export const ALL_PERMISSIONS: readonly PermissionCodeValue[] = Object.values(PermissionCode)

/** 6 角色权限矩阵：与数据库 roles.permissions 内联数组一致 */
export const ROLE_PERMISSION_MATRIX: Readonly<Record<RoleCode, readonly PermissionCodeValue[]>> = {
    platform_admin: ALL_PERMISSIONS,
    tenant_owner: ALL_PERMISSIONS,
    store_manager: [
        PermissionCode.CONTENT_READ,
        PermissionCode.CONTENT_UPDATE,
        PermissionCode.SITE_READ,
        PermissionCode.SITE_UPDATE,
        PermissionCode.PRODUCT_READ,
        PermissionCode.PRODUCT_UPDATE,
        PermissionCode.ORDER_READ,
        PermissionCode.ORDER_UPDATE,
        PermissionCode.SCENE_READ,
        PermissionCode.SCENE_UPDATE,
        PermissionCode.MEMBER_READ,
        PermissionCode.MEMBER_UPDATE,
        PermissionCode.STOCK_READ,
        PermissionCode.STOCK_UPDATE,
        PermissionCode.NOTIFY_READ,
        PermissionCode.NOTIFY_UPDATE,
        PermissionCode.LOGISTICS_READ,
        PermissionCode.LOGISTICS_UPDATE,
        PermissionCode.FILE_MANAGE,
        PermissionCode.COUPON_READ,
        PermissionCode.COUPON_MANAGE,
        PermissionCode.PROMOTION_READ,
        PermissionCode.DASHBOARD_READ,
        PermissionCode.PROMOTION_MANAGE,
    ],
    cashier: [
        PermissionCode.PRODUCT_READ,
        PermissionCode.ORDER_READ,
        PermissionCode.ORDER_UPDATE,
        PermissionCode.SCENE_READ,
        PermissionCode.CREDIT_READ,
        PermissionCode.COUPON_READ,
        PermissionCode.PROMOTION_READ,
        PermissionCode.DASHBOARD_READ,
        PermissionCode.MEMBER_READ,
        PermissionCode.STOCK_READ,
        PermissionCode.LOGISTICS_READ,
    ],
    finance: [
        PermissionCode.AGENT_READ,
        PermissionCode.ORDER_READ,
        PermissionCode.PAYMENT_READ,
        PermissionCode.PAYMENT_UPDATE,
        PermissionCode.CREDIT_READ,
        PermissionCode.COUPON_READ,
        PermissionCode.PROMOTION_READ,
        PermissionCode.DASHBOARD_READ,
        PermissionCode.CREDIT_MANAGE,
        PermissionCode.MEMBER_READ,
        PermissionCode.STOCK_READ,
        PermissionCode.LOGISTICS_READ,
    ],
    support: [
        PermissionCode.AGENT_READ,
        PermissionCode.ORDER_READ,
        PermissionCode.PRODUCT_READ,
        PermissionCode.SCENE_READ,
        PermissionCode.SYSTEM_LOG,
        PermissionCode.CREDIT_READ,
        PermissionCode.COUPON_READ,
        PermissionCode.PROMOTION_READ,
        PermissionCode.DASHBOARD_READ,
        PermissionCode.MEMBER_READ,
        PermissionCode.NOTIFY_READ,
        PermissionCode.LOGISTICS_READ,
    ],
}

/** 读取指定角色的权限码集合 */
export function getRolePermissions(role: RoleCode): readonly PermissionCodeValue[] {
    return ROLE_PERMISSION_MATRIX[role]
}
