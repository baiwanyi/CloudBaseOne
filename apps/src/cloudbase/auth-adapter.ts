/**
 * CloudBase 认证适配器：把官方 v3 认证门面暴露为业务稳定接口。
 * 复用约定：业务 Hooks 只依赖本模块，不直接引用 SDK 的版本相关细节；
 * 类型与返回值直接复用 cloudsdkone 转出的官方 v3 定义。
 * 关键约束：OTP 校验与改密使用官方返回的回调闭包（已绑定 messageId），不自建缓存或消息 ID 管理。
 */
import type { CloudbaseAuth } from './context'
import type {
    V3AuthOtpResponse,
    V3AuthResponse,
    V3OAuthResponse,
    V3ReauthenticateRes,
    V3SignInRes,
    V3SignInWithOAuthCredentials,
    V3SignInWithPasswordCredentials,
    V3SignInWithPasswordlessCredentials,
    V3SignUpCredentials,
    V3SignUpResponse,
    V3UpdatePasswordCallback,
    V3UpdateUserAttributes,
    V3VerifyOtpCallback,
} from 'cloudsdkone'

/** 访问令牌读取结果 */
export interface AccessTokenResult {
    readonly accessToken: string
}

/** 从当前会话读取访问令牌；无会话时抛出可识别错误 */
export async function readAccessToken(auth: CloudbaseAuth): Promise<AccessTokenResult> {
    const { data, error }: V3SignInRes = await auth.getSession()
    if (error !== null) throw error
    const token = data.session?.access_token
    if (token === undefined || token.length === 0) throw new Error('未获取到有效的访问令牌')
    return { accessToken: token }
}

/** 密码登录：按官方 SignInWithPasswordCredentials 透传 */
export function signInWithPassword(
    auth: CloudbaseAuth,
    credentials: V3SignInWithPasswordCredentials,
): Promise<V3AuthResponse> {
    return auth.signInWithPassword(credentials)
}

/** 邮箱/手机号 + 密码注册：返回官方 SignUpRes（可能为 session 或 verifyOtp 闭包） */
export function signUpWithPassword(
    auth: CloudbaseAuth,
    credentials: V3SignUpCredentials,
): Promise<V3SignUpResponse> {
    return auth.signUp(credentials)
}

/** 发送邮箱验证码：仅登录已有账号（shouldCreateUser=false），返回官方校验闭包 */
export function requestEmailCode(
    auth: CloudbaseAuth,
    email: string,
    options?: V3SignInWithPasswordlessCredentials['options'],
): Promise<V3AuthOtpResponse> {
    return auth.signInWithOtp({ email, options: { shouldCreateUser: false, ...options } })
}

/** 校验邮箱验证码：使用发码返回的官方闭包 */
export function verifyEmailCode(verify: V3VerifyOtpCallback, token: string): Promise<V3SignInRes> {
    return verify({ token })
}

/** 发送短信验证码：仅建立验证流程，不建立会话，返回官方校验闭包 */
export function sendPhoneCode(auth: CloudbaseAuth, phone: string): Promise<V3AuthOtpResponse> {
    return auth.signInWithOtp({ phone, options: { shouldCreateUser: false } })
}

/** 校验短信验证码：使用发码返回的官方闭包 */
export function verifySmsCode(verify: V3VerifyOtpCallback, token: string): Promise<V3SignInRes> {
    return verify({ token })
}

/** 重新认证：返回官方 data.updateUser 闭包，由调用方持有 */
export function requestPasswordNonce(auth: CloudbaseAuth): Promise<V3ReauthenticateRes> {
    return auth.reauthenticate()
}

/** 用验证码更新密码：调用官方 reauthenticate 返回的闭包 */
export function confirmPasswordChange(
    updater: V3UpdatePasswordCallback,
    attributes: V3UpdateUserAttributes,
): Promise<V3SignInRes> {
    return updater(attributes)
}

/** 第三方登录：发起 OAuth 跳转；provider 按官方 string 类型透传 */
export function startOAuth(
    auth: CloudbaseAuth,
    credentials: V3SignInWithOAuthCredentials,
): Promise<V3OAuthResponse> {
    return auth.signInWithOAuth(credentials)
}
