/**
 * 认证领域 DTO 契约：定义当前用户状态、用户资料白名单与登录失败上报的前后端共享数据结构。
 * 复用约定：AuthUser 为前端可见白名单，字段由服务端按 tenant_user 身份与角色矩阵装配后下发。
 * 关键约束：本模块只描述数据形状，不含任何令牌、密钥或令牌派生逻辑。
 */

/** 前端可见的用户资料白名单 */
export interface AuthUser {
    uid: string
    nickname: string
    avatar: string
    role: string
    permissions: string[]
}

/** 登录失败上报响应：仅确认已记录 */
export interface LoginFailureResult {
    ok: boolean
}

/** 当前登录用户状态：Bearer 会话经 /auth/currentUser 返回 */
export interface CurrentUserState {
    authenticated: true
    uid: string
    tenantId: number
    storeIds: number[]
    permissions: string[]
    user: AuthUser
}
