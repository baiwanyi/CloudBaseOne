/**
 * 登录编排 Hook：统一密码 / 邮箱 OTP / OAuth 三种登录、换票与会话缓存写入。
 * 复用约定：SDK 调用与换票服务分离，失败上报经 authService，会话写入统一走 auth/session。
 * 关键约束：凭证类失败才上报封禁计数；换票前校验 uid 非空；OTP 校验句柄由发码结果闭包保存。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { setUserInfo } from '@apps/auth/session'
import { useAuth } from '@apps/cloudbase'
import { authService } from '@apps/services'
import { generateDeviceFingerprint, ROUTES, setCsrfToken } from '@apps/utils'
import { useCountdown } from './useCountdown'

/** 登录方式 */
export type LoginMode = 'password' | 'email'

/** OAuth 提供方 */
export type OAuthProvider = 'google' | 'wechat'

/** OTP 校验闭包类型：从 SDK signInWithOtp 返回数据的 verifyOtp 推导 */
type SignInWithOtpResult = Awaited<ReturnType<ReturnType<typeof useAuth>['signInWithOtp']>>
export type OtpVerifyFn = NonNullable<Extract<SignInWithOtpResult, { error: null }>['data']['verifyOtp']>

/** useLogin 返回值 */
export interface UseLoginResult {
    loginMode: LoginMode
    setLoginMode: (mode: LoginMode) => void
    email: string
    setEmail: (value: string) => void
    password: string
    setPassword: (value: string) => void
    emailCode: string
    setEmailCode: (value: string) => void
    isCodeSent: boolean
    resendSeconds: number
    isSubmitting: boolean
    isBlocked: boolean
    blockMessage: string
    submitPassword: () => Promise<void>
    sendEmailCode: () => Promise<void>
    submitEmailCode: () => Promise<void>
    oauthLogin: (provider: OAuthProvider) => Promise<void>
}

/** 安全跳转：仅接受站内绝对路径，防开放重定向 */
function safeRedirect(raw: string | null): string {
    if (raw === null || !raw.startsWith('/') || raw.startsWith('//')) return ROUTES.HOME
    return raw
}

/**
 * 从登录返回的用户对象解析 uid：SDK 转换后的 User 使用 id，原始响应可能使用 uid/user_id/sub/open_id，
 * 旧账号 uid 也可能位于 user_metadata.uid；依次取首个非空字符串。
 */
export function resolveUid(user: unknown): string {
    if (typeof user !== 'object' || user === null) return ''
    for (const key of ['uid', 'user_id', 'id', 'sub', 'open_id']) {
        const value: unknown = Reflect.get(user, key)
        if (typeof value === 'string' && value.length > 0) return value
    }
    const metadata: unknown = Reflect.get(user, 'user_metadata')
    if (typeof metadata === 'object' && metadata !== null) {
        const nestedUid: unknown = Reflect.get(metadata, 'uid')
        if (typeof nestedUid === 'string' && nestedUid.length > 0) return nestedUid
    }
    return ''
}

/** 从错误对象提取可展示文案 */
function errorMessage(err: unknown, fallback: string): string {
    if (err instanceof Error && err.message.trim().length > 0) return err.message.trim()
    if (typeof err === 'object' && err !== null) {
        const value: unknown = Reflect.get(err, 'message')
        if (typeof value === 'string' && value.trim().length > 0) return value.trim()
    }
    return fallback
}

/** 登录编排 */
export function useLogin(): UseLoginResult {
    const auth = useAuth()
    const navigate = useNavigate()
    const [searchParams] = useSearchParams()
    const [loginMode, setLoginMode] = useState<LoginMode>('password')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [emailCode, setEmailCode] = useState('')
    const [isCodeSent, setIsCodeSent] = useState(false)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [isBlocked, setIsBlocked] = useState(false)
    const [blockMessage, setBlockMessage] = useState('')
    const [deviceFingerprint, setDeviceFingerprint] = useState('')
    const verifyOtpRef = useRef<OtpVerifyFn | null>(null)
    const { seconds: resendSeconds, start: startResendCountdown } = useCountdown()

    const redirectTarget = useMemo(
        () => safeRedirect(searchParams.get('redirect_to')),
        [searchParams],
    )

    useEffect(() => {
        let cancelled = false
        void generateDeviceFingerprint().then((fp) => {
            if (!cancelled) setDeviceFingerprint(fp)
        })
        return () => {
            cancelled = true
        }
    }, [])

    /** 换票成功后写会话并跳转 */
    const finishLogin = useCallback(async (uid: string, provider: string, sdkAccessToken: string): Promise<void> => {
        if (uid.length === 0) throw new Error('CloudBase 未返回有效的用户标识')
        const result = await authService.cloudbaseLogin(
            {
                uid,
                provider,
                ...(email.length > 0 ? { email } : {}),
                ...(deviceFingerprint.length > 0 ? { deviceFingerprint } : {}),
            },
            sdkAccessToken,
        )
        if (result.sessionId.length === 0) throw new Error('后端未签发登录会话')
        if (result.csrfToken.length > 0) setCsrfToken(result.csrfToken)
        setUserInfo({ ...result.user })
        toast.success('登录成功')
        navigate(redirectTarget)
    }, [deviceFingerprint, email, navigate, redirectTarget])

    /** 密码登录：SDK 登录 → 取 token → 换票；失败上报仅针对凭证类错误 */
    const submitPassword = useCallback(async (): Promise<void> => {
        if (isBlocked) return
        if (email.trim().length === 0 || password.length === 0) {
            toast.error('请输入邮箱和密码')
            return
        }
        setIsSubmitting(true)
        setBlockMessage('')
        try {
            const result = await auth.signInWithPassword({ email: email.trim(), password })
            if (result.error) {
                toast.error(errorMessage(result.error, '用户名或密码错误'))
                try {
                    const report = await authService.reportFailure({
                        username: email.trim(),
                        ...(deviceFingerprint.length > 0 ? { deviceFingerprint } : {}),
                        provider: 'password',
                    })
                    if (report.details?.blocked === true) {
                        setIsBlocked(true)
                        setBlockMessage('登录尝试过多，已被临时封禁 30 分钟')
                    }
                } catch {
                    // 上报失败不阻断主错误提示
                }
                return
            }
            const signedUser = result.data.user ?? result.data.session?.user ?? auth.currentUser ?? null
            const uid = resolveUid(signedUser)
            const token = await auth.getAccessToken()
            await finishLogin(uid, 'password', token.accessToken)
        } catch (err) {
            toast.error(errorMessage(err, '登录失败，请稍后重试'))
        } finally {
            setIsSubmitting(false)
        }
    }, [auth, deviceFingerprint, email, finishLogin, isBlocked, password])

    /** 邮箱发码：仅登录已有账号（shouldCreateUser=false），冷却内禁止重发 */
    const sendEmailCode = useCallback(async (): Promise<void> => {
        if (resendSeconds > 0) return
        if (email.trim().length === 0) {
            toast.error('请输入注册邮箱')
            return
        }
        setIsSubmitting(true)
        try {
            const result = await auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false } })
            if (result.error) throw result.error
            const verifyOtp = result.data.verifyOtp
            if (typeof verifyOtp !== 'function') throw new Error('未获取到验证码校验句柄')
            verifyOtpRef.current = verifyOtp
            setIsCodeSent(true)
            startResendCountdown(60)
            toast.success('验证码已发送，请查收邮箱')
        } catch (err) {
            toast.error(`发送验证码失败：${errorMessage(err, '请稍后重试')}`)
        } finally {
            setIsSubmitting(false)
        }
    }, [auth, email, resendSeconds, startResendCountdown])

    /** 邮箱验证码登录：调发码响应返回的闭包校验 → 取 token → 换票 */
    const submitEmailCode = useCallback(async (): Promise<void> => {
        if (verifyOtpRef.current === null) {
            toast.error('请先获取验证码')
            return
        }
        if (emailCode.trim().length === 0) {
            toast.error('请输入验证码')
            return
        }
        setIsSubmitting(true)
        try {
            const result = await verifyOtpRef.current({ token: emailCode.trim() })
            if (result.error) throw result.error
            const uid = resolveUid(result.data?.user ?? result.data?.session?.user ?? auth.currentUser ?? null)
            const token = await auth.getAccessToken()
            await finishLogin(uid, 'email', token.accessToken)
        } catch (err) {
            toast.error(`邮箱登录失败：${errorMessage(err, '验证码无效')}`)
        } finally {
            setIsSubmitting(false)
        }
    }, [auth, emailCode, finishLogin])

    /** OAuth 登录：跳转第三方，回调后由会话恢复流程换票 */
    const oauthLogin = useCallback(async (provider: OAuthProvider): Promise<void> => {
        setIsSubmitting(true)
        try {
            const result = await auth.signInWithOAuth({
                provider,
                options: { skipBrowserRedirect: true },
            })
            const url = result?.data?.url
            if (typeof url === 'string' && url.length > 0) {
                window.location.href = url
                return
            }
            toast.error('未获取到第三方登录跳转地址')
        } catch (err) {
            toast.error(`第三方登录失败：${errorMessage(err, '请稍后重试')}`)
        } finally {
            setIsSubmitting(false)
        }
    }, [auth])

    return {
        loginMode,
        setLoginMode,
        email,
        setEmail,
        password,
        setPassword,
        emailCode,
        setEmailCode,
        isCodeSent,
        resendSeconds,
        isSubmitting,
        isBlocked,
        blockMessage,
        submitPassword,
        sendEmailCode,
        submitEmailCode,
        oauthLogin,
    }
}
