/**
 * 认证端点路径常量：集中声明 Auth 系列与用户权限管理端点的网关相对路径。
 * 复用约定：前端服务层与云函数路由表共用同一份路径，避免字符串漂移。
 * 关键约束：路径以 / 开头且不含查询串，网关统一挂 /api 前缀；管理面端点均为 POST 并走会话与 CSRF 校验。
 */

/** Auth 端点相对路径 */
export const AuthEndpoint = {
    CLOUDBASE_LOGIN: '/auth/cloudbase/login',
    LOCAL_LOGIN: '/auth/local/login',
    LOCAL_REGISTER: '/auth/local/register',
    LOGIN_FAILURE: '/auth/login/failure',
    PASSWORD_CHANGED: '/auth/password',
    REFRESH: '/auth/refresh',
    SESSION: '/auth/session',
    LOGOUT: '/auth/logout',
    ROLE_UPDATE: '/auth/admin/role',
} as const

/** 用户与角色管理端点相对路径 */
export const AdminEndpoint = {
    USER_LIST: '/auth/admin/users/list',
    USER_DETAIL: '/auth/admin/users/detail',
    USER_UPDATE: '/auth/admin/users/update',
    USER_DELETE: '/auth/admin/users/delete',
    ROLE_LIST: '/auth/admin/roles/list',
    ROLE_CREATE: '/auth/admin/roles/create',
    ROLE_UPDATE: '/auth/admin/roles/update',
    ROLE_DELETE: '/auth/admin/roles/delete',
    ROLE_PERMISSIONS: '/auth/admin/roles/permissions',
    PERMISSION_LIST: '/auth/admin/permissions/list',
} as const

export type AuthEndpointValue = (typeof AuthEndpoint)[keyof typeof AuthEndpoint]
export type AdminEndpointValue = (typeof AdminEndpoint)[keyof typeof AdminEndpoint]

/** 日志端点相对路径 */
export const LogEndpoint = {
    LIST: '/system/logs',
    DETAIL: '/system/logs/:id',
    EXPORT: '/system/logs/export',
    LOGIN_LIST: '/system/login-logs',
    LOGIN_ALERTS: '/system/login-logs/alerts',
    AUDIT_RUN: '/system/audit/run',
} as const

export type LogEndpointValue = (typeof LogEndpoint)[keyof typeof LogEndpoint]

/** 仪表盘端点相对路径 */
export const DashboardEndpoint = {
    MONITOR: '/system/cloudbase/monitor',
    PACKAGE_USAGE: '/system/cloudbase/package-usage/current',
} as const
