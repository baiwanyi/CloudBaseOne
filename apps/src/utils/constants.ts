/**
 * 浏览器端安全常量：应用信息、路由路径与语言偏好默认值。
 * 复用约定：路由与语言偏好键集中定义，页面与请求工具只引用常量不硬编码字面量。
 * 关键约束：仅保存非敏感展示信息，不写入任何密钥或环境相关值；单租户标识与契约包保持一致。
 */
import { FIXED_TENANT_ID } from '@packages/contracts'

export const APP_INFO = {
    name: 'CloudbaseOne',
    slogan: '又一个 CloudbaseOne 站点',
    author: 'Baiwanyi',
} as const

export const ROUTES = {
    HOME: '/',
    LOGIN: '/auth/login',
    REGISTER: '/auth/register',
    DASHBOARD: '/dashboard',
} as const

/** 系统配置的单租户标识：服务端固定单租户，前端请求统一携带此值 */
export const OPTIONS_TENANT_ID = FIXED_TENANT_ID

/** 语言偏好存储键与默认值：语言 Provider 与 useTranslation 共用，避免读写键漂移 */
export const LANG_KEY = 'cloudbaseone_lang'
export const DEFAULT_LANG = 'zh-CN'
