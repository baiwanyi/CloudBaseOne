/**
 * 登录编排 Hook：统一密码 / 邮箱 OTP / 短信 OTP / OAuth 登录、换票与会话缓存写入。
 * 复用约定：SDK 调用经 @apps/cloudbase 认证适配器，换票服务分离，失败上报经 authService。
 * 关键约束：凭证类失败才上报封禁计数；换票前校验 uid 非空；OTP 校验使用发码返回的官方闭包；失败上报仅在 FORBIDDEN 业务码时进入封禁态。
 */
'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { readAccessToken, requestEmailCode, sendPhoneCode, signInWithPassword, startOAuth, useAuth, verifyEmailCode, verifySmsCode } from '@apps/cloudbase'
import { extractOAuthState, safeRedirectTarget, saveOAuthContext } from '@apps/cloudbase/OAuthSessionBridge'
import { setUserInfo } from '@apps/cloudbase/session'
import { useCountdown } from '@apps/hooks/useCountdown'
import { authService } from '@apps/services'
import type { OAuthProvider } from '@apps/types/oauth'
import { generateDeviceFingerprint, setCsrfToken } from '@apps/utils'
import { ApiBizError } from '@packages/http'
import type { LoginErrors, LoginFormValues, LoginMode } from '../Auth.types'
import type { V3VerifyOtpCallback } from 'cloudsdkone'

/** 登录表单校验：密码登录需手机号或邮箱与密码，发码/验证码登录仅需邮箱或手机号 */
const emailField = z.string().trim().pipe(z.email('请输入正确的邮箱地址'))
const phoneField = z.string().trim().regex(/^1[3-9]\d{9}$/, '请输入正确的手机号')
const accountField = z.string().trim().max(128, '账号过长').refine(
    (value) => /^1[3-9]\d{9}$/u.test(value) || z.email().safeParse(value).success,
    '请输入正确的手机号或邮箱',
)
const emailSchema = z.object({ email: emailField })
const phoneSchema = z.object({ phone: phoneField })
const passwordLoginSchema = z.object({
    phone: accountField,
    password: z.string().min(1, '请输入密码').max(256, '密码过长'),
})
const emailCodeSchema = z.object({ code: z.string().trim().min(1, '请输入验证码') })
const smsCodeSchema = z.object({ code: z.string().trim().min(1, '请输入验证码') })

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
    phone: string
    setPhone: (value: string) => void
    smsCode: string
    setSmsCode: (value: string) => void
    isSmsCodeSent: boolean
    smsResendSeconds: number
    isLoggingIn: boolean
    isSendingCode: boolean
    isFormFilled: boolean
    errors: LoginErrors
    isBlocked: boolean
    blockMessage: string
    submit: () => Promise<void>
    submitPassword: () => Promise<void>
    sendEmailCode: () => Promise<void>
    submitEmailCode: () => Promise<void>
    sendSmsCode: () => Promise<void>
    submitSmsCode: () => Promise<void>
    oauthLogin: (provider: OAuthProvider) => Promise<void>
}

/**
 * 从官方 User 对象解析 uid：按 v3 User 类型定义，顶层主键为 id，
 * user_metadata.uid 为用户元数据中的 ID；取首个非空字符串。
 */
export function resolveUid(user: unknown): string {
    if (typeof user !== 'object' || user === null) return ''
    const id: unknown = Reflect.get(user, 'id')
    if (typeof id === 'string' && id.length > 0) return id
    const metadata: unknown = Reflect.get(user, 'user_metadata')
    if (typeof metadata === 'object' && metadata !== null) {
        const nestedUid: unknown = Reflect.get(metadata, 'uid')
        if (typeof nestedUid === 'string' && nestedUid.length > 0) return nestedUid
    }
    return ''
}

/** 把 zod 校验问题按字段路径归类；每个字段只保留首条错误 */
export function toFieldErrors(issues: z.core.$ZodIssue[]): LoginErrors {
    const errors: LoginErrors = {}
    for (const issue of issues) {
        const field = issue.path[0]
        if (field === 'email' || field === 'password' || field === 'phone' || field === 'code') {
            if (errors[field] === undefined) errors[field] = issue.message
        }
    }
    return errors
}

/** 按登录模式把提交路由到对应处理器 */
export function dispatchSubmit(
    mode: LoginMode,
    handlers: {
        password: () => Promise<void>
        email: () => Promise<void>
        sms: () => Promise<void>
    },
): Promise<void> {
    if (mode === 'password') return handlers.password()
    if (mode === 'email') return handlers.email()
    return handlers.sms()
}

/** 按当前登录模式判断必填字段是否已填齐 */
function checkFormFilled(mode: LoginMode, values: LoginFormValues): boolean {
    if (mode === 'password') return values.phone.trim().length > 0 && values.password.length > 0
    if (mode === 'email') return values.email.trim().length > 0 && values.emailCode.trim().length > 0
    return values.phone.trim().length > 0 && values.smsCode.trim().length > 0
}

/** 官方文档错误码到中文文案的映射 */
const AUTH_ERROR_MESSAGES: Record<string, string> = {
    not_found: '账号或凭证不正确',
    password_not_set: '当前用户未设置密码，请使用验证码或第三方登录',
    invalid_password: '账号或凭证不正确',
    user_pending: '该用户未激活，请联系管理员',
    user_blocked: '该用户已被停用，请联系管理员',
    invalid_status: '密码重试次数过多，请稍后再试',
    invalid_two_factor: '二次验证码不匹配或已过时，请重新获取',
    invalid_argument: '验证码已过期或不正确，请重新获取',
    code_expired: '验证码已过期，请重新获取',
    max_attempts_exceeded: '验证次数过多，请稍后重试',
    resource_exhausted: '发送频率过高，请稍后再试',
    captcha_required: '需要完成滑块验证码',
    captcha_invalid: '滑块验证码校验失败，请重试',
    login_type_disabled: '该登录方式未开启，请联系管理员',
    unimplemented: '短信或邮件通道未配置，请联系管理员',
    unavailable: '服务暂不可用，请稍后再试',
    internal: '服务内部错误，请稍后再试',
    unreachable: '网络连接失败，请检查网络设置后重试',
    unauthenticated: '认证已失效，请重新登录',
    failed_precondition: '前置条件不满足，请检查输入或联系管理员',
    permission_denied: '权限不足，请检查安全域名配置',
    missing_required_param: '缺少必填参数，请检查输入',
}

/** 从官方 AuthError 提取可展示文案：优先按 code 映射，其次使用 message */
export function errorMessage(err: unknown, fallback: string): string {
    if (typeof err === 'object' && err !== null) {
        const code: unknown = Reflect.get(err, 'code')
        if (typeof code === 'string' && AUTH_ERROR_MESSAGES[code] !== undefined) {
            return AUTH_ERROR_MESSAGES[code]
        }
        const message: unknown = Reflect.get(err, 'message')
        if (typeof message === 'string' && message.trim().length > 0) return message.trim()
    }
    return fallback
}

/** 失败上报结果解析：仅 FORBIDDEN 业务码表示触发或处于封禁，返回服务端封禁文案；其余错误返回 null */
export function resolveFailureReportBlock(err: unknown): string | null {
    if (err instanceof ApiBizError && err.code === 'FORBIDDEN') {
        return err.message.length > 0 ? err.message : '登录尝试过多，请稍后再试'
    }
    return null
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
    const [phone, setPhone] = useState('')
    const [smsCode, setSmsCode] = useState('')
    const [isSmsCodeSent, setIsSmsCodeSent] = useState(false)
    const [isLoggingIn, setIsLoggingIn] = useState(false)
    const [isSendingCode, setIsSendingCode] = useState(false)
    const [errors, setErrors] = useState<LoginErrors>({})
    const [isBlocked, setIsBlocked] = useState(false)
    const [blockMessage, setBlockMessage] = useState('')
    const [deviceFingerprint, setDeviceFingerprint] = useState('')
    const emailOtpVerifyRef = useRef<V3VerifyOtpCallback | null>(null)
    const smsOtpVerifyRef = useRef<V3VerifyOtpCallback | null>(null)
    const { seconds: resendSeconds, start: startResendCountdown } = useCountdown()
    const { seconds: smsResendSeconds, start: startSmsResendCountdown } = useCountdown()

    const redirectTarget = useMemo(
        () => safeRedirectTarget(searchParams.get('redirect_to')),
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
        if (result.csrfToken.length === 0 || result.user.uid.length === 0) throw new Error('后端未签发登录会话')
        if (result.csrfToken.length > 0) setCsrfToken(result.csrfToken)
        setUserInfo({ ...result.user })
        navigate(redirectTarget)
    }, [deviceFingerprint, email, navigate, redirectTarget])

    /** 密码登录：SDK 登录 → 取 token → 换票；失败上报仅针对凭证类错误 */
    const submitPassword = useCallback(async (): Promise<void> => {
        if (isBlocked) return
        setErrors({})
        const parsed = passwordLoginSchema.safeParse({ phone, password })
        if (!parsed.success) {
            setErrors(toFieldErrors(parsed.error.issues))
            return
        }
        setIsLoggingIn(true)
        setBlockMessage('')
        try {
            const account = phone.trim()
            const credentials = account.includes('@')
                ? { email: account, password }
                : { phone: account, password }
            const result = await signInWithPassword(auth, credentials)
            if (result.error) {
                // 与错误提示同批解除 loading，避免等待失败上报请求导致按钮禁用延迟
                setIsLoggingIn(false)
                setErrors({ general: errorMessage(result.error, '手机号或密码错误') })
                try {
                    await authService.reportFailure({
                        username: phone.trim(),
                        ...(deviceFingerprint.length > 0 ? { deviceFingerprint } : {}),
                        provider: 'password',
                    })
                } catch (reportError) {
                    const blockReason = resolveFailureReportBlock(reportError)
                    if (blockReason !== null) {
                        setIsBlocked(true)
                        setBlockMessage(blockReason)
                    }
                    // 其他上报失败不阻断主错误提示
                }
                return
            }
            const uid = resolveUid(result.data.user)
            const token = await readAccessToken(auth)
            await finishLogin(uid, 'password', token.accessToken)
        } catch (err) {
            setErrors({ general: errorMessage(err, '登录失败，请稍后重试') })
        } finally {
            setIsLoggingIn(false)
        }
    }, [auth, deviceFingerprint, finishLogin, isBlocked, password, phone])

    /** 邮箱发码：仅登录已有账号（shouldCreateUser=false），冷却内禁止重发 */
    const sendEmailCode = useCallback(async (): Promise<void> => {
        if (resendSeconds > 0) return
        setErrors({})
        const parsed = emailSchema.safeParse({ email })
        if (!parsed.success) {
            setErrors({ email: parsed.error.issues[0]?.message ?? '请输入注册邮箱' })
            return
        }
        setIsSendingCode(true)
        try {
            const result = await requestEmailCode(auth, email.trim())
            if (result.error) throw result.error
            if (!result.data.verifyOtp) throw new Error('未获取到邮箱验证码校验回调')
            emailOtpVerifyRef.current = result.data.verifyOtp
            setIsCodeSent(true)
            startResendCountdown(60)
            toast.success('验证码已发送，请查收邮箱')
        } catch (err) {
            setErrors({ email: `发送验证码失败：${errorMessage(err, '请稍后重试')}` })
        } finally {
            setIsSendingCode(false)
        }
    }, [auth, email, resendSeconds, startResendCountdown])

    /** 邮箱验证码登录：官方 data.verifyOtp 闭包 → 取 token → 换票 */
    const submitEmailCode = useCallback(async (): Promise<void> => {
        setErrors({})
        const emailParsed = emailSchema.safeParse({ email })
        if (!emailParsed.success) {
            setErrors({ email: emailParsed.error.issues[0]?.message ?? '请输入正确的邮箱地址' })
            return
        }
        if (!isCodeSent) {
            setErrors({ code: '请先获取验证码' })
            return
        }
        const parsed = emailCodeSchema.safeParse({ code: emailCode })
        if (!parsed.success) {
            setErrors({ code: parsed.error.issues[0]?.message ?? '请输入验证码' })
            return
        }
        const verify = emailOtpVerifyRef.current
        if (!verify) {
            setErrors({ code: '请先获取验证码' })
            return
        }
        setIsLoggingIn(true)
        try {
            const result = await verifyEmailCode(verify, emailCode.trim())
            if (result.error) throw result.error
            const uid = resolveUid(result.data.user)
            const token = await readAccessToken(auth)
            await finishLogin(uid, 'email', token.accessToken)
        } catch (err) {
            setErrors({ code: `邮箱登录失败：${errorMessage(err, '验证码无效')}` })
        } finally {
            setIsLoggingIn(false)
        }
    }, [auth, email, emailCode, finishLogin, isCodeSent])

    /** 短信发码：仅登录已有账号（shouldCreateUser=false），冷却内禁止重发 */
    const sendSmsCode = useCallback(async (): Promise<void> => {
        if (smsResendSeconds > 0) return
        setErrors({})
        const parsed = phoneSchema.safeParse({ phone })
        if (!parsed.success) {
            setErrors({ phone: parsed.error.issues[0]?.message ?? '请输入手机号' })
            return
        }
        setIsSendingCode(true)
        try {
            const result = await sendPhoneCode(auth, phone.trim())
            if (result.error) throw result.error
            if (!result.data.verifyOtp) throw new Error('未获取到短信验证码校验回调')
            smsOtpVerifyRef.current = result.data.verifyOtp
            setIsSmsCodeSent(true)
            startSmsResendCountdown(60)
            toast.success('验证码已发送，请查收短信')
        } catch (err) {
            setErrors({ phone: `发送验证码失败：${errorMessage(err, '请稍后重试')}` })
        } finally {
            setIsSendingCode(false)
        }
    }, [auth, phone, smsResendSeconds, startSmsResendCountdown])

    /** 短信验证码登录：官方 data.verifyOtp 闭包 → 取 token → 换票 */
    const submitSmsCode = useCallback(async (): Promise<void> => {
        setErrors({})
        const phoneParsed = phoneSchema.safeParse({ phone })
        if (!phoneParsed.success) {
            setErrors({ phone: phoneParsed.error.issues[0]?.message ?? '请输入正确的手机号' })
            return
        }
        if (!isSmsCodeSent) {
            setErrors({ code: '请先获取验证码' })
            return
        }
        const parsed = smsCodeSchema.safeParse({ code: smsCode })
        if (!parsed.success) {
            setErrors({ code: parsed.error.issues[0]?.message ?? '请输入验证码' })
            return
        }
        const verify = smsOtpVerifyRef.current
        if (!verify) {
            setErrors({ code: '请先获取验证码' })
            return
        }
        setIsLoggingIn(true)
        try {
            const result = await verifySmsCode(verify, smsCode.trim())
            if (result.error) throw result.error
            const uid = resolveUid(result.data.user)
            const token = await readAccessToken(auth)
            await finishLogin(uid, 'sms', token.accessToken)
        } catch (err) {
            setErrors({ code: `短信登录失败：${errorMessage(err, '验证码无效')}` })
        } finally {
            setIsLoggingIn(false)
        }
    }, [auth, finishLogin, isSmsCodeSent, phone, smsCode])

    /** OAuth 登录：保存待换票上下文后跳转第三方，回调后由桥接 Hook 换票并跳转 */
    const oauthLogin = useCallback(async (provider: OAuthProvider): Promise<void> => {
        setErrors({})
        setIsLoggingIn(true)
        try {
            const result = await startOAuth(auth, {
                provider,
                options: { skipBrowserRedirect: true },
            })
            if (result.error) throw result.error
            const url = result.data.url
            if (typeof url === 'string' && url.length > 0) {
                saveOAuthContext(window.sessionStorage, provider, redirectTarget, extractOAuthState(url))
                window.location.href = url
                return
            }
            setErrors({ general: '未获取到第三方登录跳转地址' })
        } catch (err) {
            setErrors({ general: `第三方登录失败：${errorMessage(err, '请稍后重试')}` })
        } finally {
            setIsLoggingIn(false)
        }
    }, [auth, redirectTarget])

    const submit = useCallback(
        (): Promise<void> =>
            dispatchSubmit(loginMode, {
                password: submitPassword,
                email: submitEmailCode,
                sms: submitSmsCode,
            }),
        [loginMode, submitEmailCode, submitPassword, submitSmsCode],
    )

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
        phone,
        setPhone,
        smsCode,
        setSmsCode,
        isSmsCodeSent,
        smsResendSeconds,
        isLoggingIn,
        isSendingCode,
        isFormFilled: checkFormFilled(loginMode, { email, emailCode, password, phone, smsCode }),
        errors,
        isBlocked,
        blockMessage,
        submit,
        submitPassword,
        sendEmailCode,
        submitEmailCode,
        sendSmsCode,
        submitSmsCode,
        oauthLogin,
    }
}
