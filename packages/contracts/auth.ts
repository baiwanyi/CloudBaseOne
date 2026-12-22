/**
 * 认证领域 DTO 契约：定义登录/会话/用户资料的前后端共享数据结构。
 * 复用约定：AuthUser 为前端可见白名单，字段由服务端按权限装配后下发。
 * 关键约束：本模块只描述数据形状，不含任何令牌、密钥或令牌派生逻辑。
 */

/** 登录方式：与换票端点 provider 字段一致 */
export type LoginProvider = 'password' | 'email' | 'google' | 'wechat' | 'oauth' | 'local'

/** 前端可见的用户资料白名单 */
export interface AuthUser {
    uid: string
    nickname: string
    avatar: string
    role: string
    permissions: string[]
}

/** 换票成功响应：凭据由 HttpOnly Cookie 承载，sessionId 仅确认签发 */
export interface LoginResult {
    sessionId: string
    csrfToken: string
    user: AuthUser
    registrationStatus: 'registered' | 'needs_completion'
}

/** 令牌刷新响应：新会话与刷新令牌均由 HttpOnly Cookie 下发，响应体只回传展示态 */
export interface RefreshResult {
    csrfToken: string
    user: AuthUser
}

/** 会话探测响应：authenticated 恒为 true 时字段有效 */
export interface SessionState {
    authenticated: true
    uid: string
    csrfToken: string
    user: AuthUser
    permissions: string[]
}

/** 登录失败上报响应：details.blocked 为 true 表示已触发封禁 */
export interface LoginFailureResult {
    remaining?: number
    details?: { blocked?: boolean }
}

/** 换票请求体 */
export interface CloudbaseLoginInput {
    uid: string
    provider: LoginProvider
    email?: string
    deviceFingerprint?: string
}

/** 登录失败上报请求体 */
export interface LoginFailureInput {
    username: string
    deviceFingerprint?: string
    provider?: string
}

/** 本地密码登录请求体 */
export interface LocalLoginInput {
    username: string
    password: string
}
