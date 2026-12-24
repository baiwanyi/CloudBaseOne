/**
 * CloudBase 认证门面与适配层：收口 SDK 认证实例并向业务 Hooks 暴露稳定方法。
 * 复用约定：业务层统一经本模块调用 CloudbaseAuthService，参数与返回值沿用 cloudsdkone 官方 v3 类型。
 * 关键约束：OTP 校验与改密使用官方返回的回调闭包（已绑定 messageId），不自建缓存或消息 ID 管理。
 */
import type { CloudbaseAuth } from './context'
import type {
    CloudbaseAuthService,
    V3AuthOtpResponse,
    V3AuthResponse,
    V3OAuthResponse,
    V3OnAuthStateChangeCallback,
    V3ReauthenticateRes,
    V3ResetPasswordForEmailRes,
    V3SignInRes,
    V3SignInWithOAuthCredentials,
    V3SignInWithPasswordCredentials,
    V3SignInWithPasswordlessCredentials,
    V3SignUpCredentials,
    V3SignUpResponse,
    V3UpdatePasswordCallback,
    V3UpdateUserAttributes,
    V3UserAttributes,
    V3VerifyOtpCallback,
    V3VerifyOtpParams,
} from 'cloudsdkone'

/** v3 认证门面：仅收口实例，参数与返回值沿用 CloudBase Auth 官方定义 */
export class AuthFacade {
    private readonly service: CloudbaseAuthService

    constructor(service: CloudbaseAuthService) {
        this.service = service
    }

    signInWithPassword(credentials: V3SignInWithPasswordCredentials): Promise<V3AuthResponse> {
        return this.service.signInWithPassword(credentials)
    }

    signUp(credentials: V3SignUpCredentials): Promise<V3SignUpResponse> {
        return this.service.signUp(credentials)
    }

    signInWithOtp(credentials: V3SignInWithPasswordlessCredentials): Promise<V3AuthOtpResponse> {
        return this.service.signInWithOtp(credentials)
    }

    signInWithOAuth(credentials: V3SignInWithOAuthCredentials): Promise<V3OAuthResponse> {
        return this.service.signInWithOAuth(credentials)
    }

    getSession(): Promise<V3SignInRes> {
        return this.service.getSession()
    }

    signOut(options?: Parameters<CloudbaseAuthService['signOut']>[0]): ReturnType<CloudbaseAuthService['signOut']> {
        return this.service.signOut(options)
    }

    onAuthStateChange(callback: V3OnAuthStateChangeCallback): ReturnType<CloudbaseAuthService['onAuthStateChange']> {
        return this.service.onAuthStateChange(callback)
    }

    verifyOtp(params: V3VerifyOtpParams): Promise<V3AuthResponse> {
        return this.service.verifyOtp(params)
    }

    reauthenticate(): Promise<V3ReauthenticateRes> {
        return this.service.reauthenticate()
    }

    resetPasswordForEmail(email: string, options?: Parameters<CloudbaseAuthService['resetPasswordForEmail']>[1]): Promise<V3ResetPasswordForEmailRes> {
        return this.service.resetPasswordForEmail(email, options)
    }

    updateUser(params: V3UserAttributes): ReturnType<CloudbaseAuthService['updateUser']> {
        return this.service.updateUser(params)
    }
}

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
