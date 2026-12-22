/**
 * CloudBase 认证适配器：把 SDK v4 的 GoTrue 客户端封装为业务稳定的认证接口。
 * 复用约定：业务 Hooks 只依赖本模块，不直接引用会随 SDK 版本变化的 getSession/verifyOtp/updateUser 细节。
 * 关键约束：访问令牌仅从会话读取并即时返回，不缓存、不写入存储；错误原样上抛由调用方提示。
 */
import type { CloudbaseAuth } from './context'

/** 访问令牌读取结果 */
export interface AccessTokenResult {
    readonly accessToken: string
}

/** 从当前会话读取访问令牌；无会话时抛出可识别错误 */
export async function readAccessToken(auth: CloudbaseAuth): Promise<AccessTokenResult> {
    const { data, error } = await auth.getSession()
    if (error !== null) throw error
    const token = data.session?.access_token
    if (token === undefined || token.length === 0) throw new Error('未获取到有效的访问令牌')
    return { accessToken: token }
}

/** 校验邮箱验证码：调用 v4 客户端的 verifyOtp，返回标准 { data, error } 结构 */
export function verifyEmailCode(auth: CloudbaseAuth, email: string, token: string) {
    return auth.verifyOtp({ email, token, type: 'email' })
}

/** 修改密码：v4 以 updateUser + current_password 完成，替代旧版 resetPasswordForOld */
export function changePassword(auth: CloudbaseAuth, currentPassword: string, newPassword: string) {
    return auth.updateUser({ password: newPassword, current_password: currentPassword })
}

/** 第三方登录：发起 OAuth 跳转；provider 由调用方按配置传入 */
export function startOAuth(auth: CloudbaseAuth, provider: string) {
    type OAuthProvider = Parameters<typeof auth.signInWithOAuth>[0]['provider']
    return auth.signInWithOAuth({
        provider: provider as OAuthProvider,
        options: { skipBrowserRedirect: true },
    })
}
