/**
 * CloudBase Auth（v3）认证门面：按官方文档透传认证方法，不改写参数与返回结构。
 * 复用约定：业务层只调用本门面，底层统一复用 cloudsdkone 的 CloudbaseAuthService，不重复初始化 SDK。
 * 关键约束：OTP 校验与改密均使用官方返回的回调闭包，不在门面内缓存验证码或消息 ID；
 * 所有方法签名与返回值直接采用官方 v3 类型，保持与文档完全一致。
 */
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
    V3UserAttributes,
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
