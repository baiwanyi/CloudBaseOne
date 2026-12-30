/**
 * 认证端点路径常量：集中声明 Auth 系列与租户用户/角色管理端点的网关相对路径。
 * 复用约定：前端服务层与云函数路由表共用同一份路径，避免字符串漂移。
 * 关键约束：路径以 / 开头且不含查询串，网关统一挂 /api 前缀；管理面端点均为 POST 并走 Bearer 身份与权限码校验。
 */

/** Auth 端点相对路径 */
export const AuthEndpoint = {
    CURRENT_USER: '/auth/currentUser',
    LOGIN_REPORT: '/auth/internal/loginReport',
} as const

/** 租户用户与角色管理端点相对路径 */
export const AdminEndpoint = {
    TENANT_USER_LIST: '/auth/admin/tenantUser/list',
    TENANT_USER_CREATE: '/auth/admin/tenantUser/create',
    TENANT_USER_UPDATE: '/auth/admin/tenantUser/update',
    TENANT_USER_DISABLE: '/auth/admin/tenantUser/disable',
    ROLE_ASSIGN: '/auth/admin/role/assign',
    ROLE_MATRIX: '/auth/admin/role/list',
    LOGIN_LOGS: '/auth/admin/loginLogs',
} as const

export type AuthEndpointValue = (typeof AuthEndpoint)[keyof typeof AuthEndpoint]
export type AdminEndpointValue = (typeof AdminEndpoint)[keyof typeof AdminEndpoint]

/** 日志端点相对路径 */
export const LogEndpoint = {
    LIST: '/system/logs',
    DETAIL: '/system/logs/:id',
    EXPORT: '/system/logs/export',
    AUDIT_RUN: '/system/audit/run',
} as const

export type LogEndpointValue = (typeof LogEndpoint)[keyof typeof LogEndpoint]

/** 仪表盘端点相对路径 */
export const DashboardEndpoint = {
    MONITOR: '/system/cloudbase/monitor',
    PACKAGE_USAGE: '/system/cloudbase/package-usage/current',
    HEALTH: '/system/public/health',
} as const
