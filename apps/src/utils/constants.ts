/**
 * 浏览器端安全常量：应用信息、路由路径与语言偏好默认值。
 * 复用约定：路由与语言偏好键集中定义，页面与请求工具只引用常量不硬编码字面量。
 * 关键约束：仅保存非敏感展示信息，不写入任何密钥或环境相关值；租户由服务端推导，前端不携带租户标识。
 */
export const APP_INFO = {
    name: 'CloudbaseOne',
    slogan: '又一个 CloudbaseOne 站点',
    author: 'Baiwanyi',
    copyright: '© 2027 「appname」. All rights reserved.',
} as const

export const ROUTES = {
    HOME: '/',
    LOGIN: '/auth/login',
    REGISTER: '/auth/register',
    DASHBOARD: '/dashboard',
} as const

/** 语言偏好存储键与默认值：语言 Provider 与 useTranslation 共用，避免读写键漂移 */
export const LANG_KEY = 'cloudbaseone_lang'
export const DEFAULT_LANG = 'zh-CN'
