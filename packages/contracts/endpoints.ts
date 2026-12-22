/**
 * 认证端点路径常量：集中声明 Auth 系列端点的网关相对路径。
 * 复用约定：前端 authService 与云函数路由表共用同一份路径，避免字符串漂移。
 * 关键约束：路径以 / 开头且不含查询串，网关统一挂 /api 前缀。
 */

/** Auth 端点相对路径 */
export const AuthEndpoint = {
    CLOUDBASE_LOGIN: '/auth/cloudbase/login',
    LOCAL_LOGIN: '/auth/local/login',
    LOGIN_FAILURE: '/auth/login/failure',
    PASSWORD_CHANGED: '/auth/password',
    REFRESH: '/auth/refresh',
    SESSION: '/auth/session',
    LOGOUT: '/auth/logout',
} as const

export type AuthEndpointValue = (typeof AuthEndpoint)[keyof typeof AuthEndpoint]
