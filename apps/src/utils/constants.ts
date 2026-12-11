/**
 * 浏览器端安全常量：应用信息与路由路径。
 * 复用约定：路由集中定义，页面与请求工具只引用常量不硬编码路径字面量。
 * 关键约束：仅保存非敏感展示信息，不写入任何密钥或环境相关值。
 */
export const APP_INFO = {
    name: 'Webian React One',
    author: 'Baiwanyi',
} as const

export const ROUTES = {
    HOME: '/',
    LOGIN: '/auth/login',
    DASHBOARD: '/dashboard',
} as const
