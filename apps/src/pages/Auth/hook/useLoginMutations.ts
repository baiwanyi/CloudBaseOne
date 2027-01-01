/**
 * 登录写操作 Hook：封装密码 / 邮箱 OTP / 短信 OTP / OAuth 登录、换票与错误封禁态。
 * 复用约定：SDK 调用经 @apps/cloudbase 认证适配器，换票与失败上报经 authService，表单状态由组合器从 useLoginQuery 注入。
 * 关键约束：凭证类失败才上报封禁计数；换票前校验 uid 非空；OTP 校验使用发码返回的官方闭包；失败上报仅在 FORBIDDEN 业务码时进入封禁态。
 */
'use client'

import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { z } from 'zod'
import {
    readAccessToken,
    requestEmailCode,
    sendPhoneCode,
    signInWithPassword,
    startOAuth,
    useAuth,
    verifyEmailCode,
    verifySmsCode,
} from '@apps/cloudbase'
import { extractOAuthState, saveOAuthContext } from '@apps/cloudbase/OAuthSessionBridge'
import { setUserInfo } from '@apps/cloudbase/session'
import { useTranslation } from '@apps/hooks'
import { authService } from '@apps/services'
import type { OAuthProvider } from '@apps/types/oauth'
import { toastSuccess } from '@packages/components/Toast'
import { ApiBizError } from '@packages/http'
import type { LoginErrors, LoginMode } from '../Auth.types'
import type { UseLoginQueryResult } from './useLoginQuery'
import type { V3VerifyOtpCallback } from 'cloudsdkone'

/** 登录表单校验：错误消息存 i18n key，由 hook 经 useTranslation 翻译后写入表单错误 */
const emailField = z.string().trim().pipe(z.email('auth.error.emailInvalid'))
const phoneField = z
    .string()
    .trim()
    .regex(/^1[3-9]\d{9}$/, 'auth.error.phoneInvalid')
const accountField = z
    .string()
    .trim()
    .max(128, 'auth.error.accountTooLong')
    .refine((value) => /^1[3-9]\d{9}$/u.test(value) || z.email().safeParse(value).success, 'auth.error.accountInvalid')
const emailSchema = z.object({ email: emailField })
const phoneSchema = z.object({ phone: phoneField })
const passwordLoginSchema = z.object({
    phone: accountField,
    password: z.string().min(1, 'auth.error.passwordRequired').max(256, 'auth.error.passwordTooLong'),
})
const emailCodeSchema = z.object({ code: z.string().trim().min(1, 'auth.error.codeRequired') })
const smsCodeSchema = z.object({ code: z.string().trim().min(1, 'auth.error.codeRequired') })

/** 官方文档错误码到 i18n key 的映射，由消费方经 useTranslation 翻译 */
const AUTH_ERROR_MESSAGES: Record<string, string> = {
    not_found: 'auth.error.accountOrPassword',
    password_not_set: 'auth.error.passwordNotSet',
    invalid_password: 'auth.error.accountOrPassword',
    user_pending: 'auth.error.userPending',
    user_blocked: 'auth.error.userBlocked',
    invalid_status: 'auth.error.tooManyInvalidPassword',
    invalid_two_factor: 'auth.error.invalidTwoFactor',
    invalid_argument: 'auth.error.codeExpired',
    code_expired: 'auth.error.codeExpired',
    max_attempts_exceeded: 'auth.error.maxAttempts',
    resource_exhausted: 'auth.error.rateLimited',
    captcha_required: 'auth.error.captchaRequired',
    captcha_invalid: 'auth.error.captchaInvalid',
    login_type_disabled: 'auth.error.loginTypeDisabled',
    unimplemented: 'auth.error.channelUnconfigured',
    unavailable: 'auth.error.serviceUnavailable',
    internal: 'auth.error.internal',
    unreachable: 'auth.error.unreachable',
    unauthenticated: 'auth.error.unauthenticated',
    failed_precondition: 'auth.error.preconditionFailed',
    permission_denied: 'auth.error.permissionDenied',
    missing_required_param: 'auth.error.missingParam',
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

/** 失败上报结果解析：仅 FORBIDDEN 业务码表示触发或处于封禁，返回 i18n key；其余错误返回 null */
export function resolveFailureReportBlock(err: unknown): string | null {
    if (err instanceof ApiBizError && err.code === 'FORBIDDEN') {
        return err.message.length > 0 ? err.message : 'auth.error.tooManyLoginAttempts'
    }
    return null
}

/** useLoginMutations 返回值 */
export interface UseLoginMutationsResult {
    errors: LoginErrors
    isBlocked: boolean
    blockMessage: string
    isLoggingIn: boolean
    isSendingCode: boolean
    submit: () => Promise<void>
    submitPassword: () => Promise<void>
    sendEmailCode: () => Promise<void>
    submitEmailCode: () => Promise<void>
    sendSmsCode: () => Promise<void>
    submitSmsCode: () => Promise<void>
    oauthLogin: (provider: OAuthProvider) => Promise<void>
}

/** 登录写操作编排 */
export function useLoginMutations(query: UseLoginQueryResult): UseLoginMutationsResult {
    const { t } = useTranslation()
    const {
        loginMode,
        email,
        password,
        emailCode,
        isCodeSent,
        setIsCodeSent,
        resendSeconds,
        startResendCountdown,
        phone,
        smsCode,
        isSmsCodeSent,
        setIsSmsCodeSent,
        smsResendSeconds,
        startSmsResendCountdown,
        redirectTarget,
    } = query
    const auth = useAuth()
    const navigate = useNavigate()
    /** 把 zod / 错误码映射产出的 i18n key 翻译为展示文案；非 key 字符串由 t 原样返回 */
    const translateMessage = useCallback((message: string): string => t(message), [t])
    const [isLoggingIn, setIsLoggingIn] = useState(false)
    const [isSendingCode, setIsSendingCode] = useState(false)
    const [errors, setErrors] = useState<LoginErrors>({})
    const [isBlocked, setIsBlocked] = useState(false)
    const [blockMessage, setBlockMessage] = useState('')
    const emailOtpVerifyRef = useRef<V3VerifyOtpCallback | null>(null)
    const smsOtpVerifyRef = useRef<V3VerifyOtpCallback | null>(null)

    /** 换票成功后写会话并跳转 */
    const finishLogin = useCallback(
        async (uid: string, provider: string, sdkAccessToken: string): Promise<void> => {
            if (uid.length === 0) throw new Error(t('auth.error.uidMissing'))
            void provider
            void email
            const result = await authService.currentUser(sdkAccessToken)
            if (result.user.uid.length === 0) throw new Error(t('auth.error.userMissing'))
            setUserInfo({ ...result.user, permissions: result.permissions })
            navigate(redirectTarget)
        },
        [email, navigate, redirectTarget, t],
    )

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
            const credentials = account.includes('@') ? { email: account, password } : { phone: account, password }
            const result = await signInWithPassword(auth, credentials)
            if (result.error) {
                // 与错误提示同批解除 loading，避免等待失败上报请求导致按钮禁用延迟
                setIsLoggingIn(false)
                setErrors({ general: translateMessage(errorMessage(result.error, t('auth.error.phoneOrPassword'))) })
                try {
                    await authService.reportFailure({
                        username: phone.trim(),
                        reason: 'BAD_CREDENTIALS',
                    })
                } catch (reportError) {
                    const blockReason = resolveFailureReportBlock(reportError)
                    if (blockReason !== null) {
                        setIsBlocked(true)
                        setBlockMessage(translateMessage(blockReason))
                    }
                    // 其他上报失败不阻断主错误提示
                }
                return
            }
            const uid = resolveUid(result.data.user)
            const token = await readAccessToken(auth)
            await finishLogin(uid, 'password', token.accessToken)
        } catch (err) {
            setErrors({ general: translateMessage(errorMessage(err, t('auth.toast.loginFailed'))) })
        } finally {
            setIsLoggingIn(false)
        }
    }, [auth, finishLogin, isBlocked, password, phone, t, translateMessage])

    /** 邮箱发码：仅登录已有账号（shouldCreateUser=false），冷却内禁止重发 */
    const sendEmailCode = useCallback(async (): Promise<void> => {
        if (resendSeconds > 0) return
        setErrors({})
        const parsed = emailSchema.safeParse({ email })
        if (!parsed.success) {
            setErrors({
                email: translateMessage(parsed.error.issues[0]?.message ?? t('auth.error.registerEmailRequired')),
            })
            return
        }
        setIsSendingCode(true)
        try {
            const result = await requestEmailCode(auth, email.trim())
            if (result.error) throw result.error
            if (!result.data.verifyOtp) throw new Error(t('auth.error.otpEmailCallbackMissing'))
            emailOtpVerifyRef.current = result.data.verifyOtp
            setIsCodeSent(true)
            startResendCountdown(60)
            toastSuccess(t('auth.toast.emailCodeSent'))
        } catch (err) {
            setErrors({
                email: t('auth.error.sendCodeFailed', {
                    reason: translateMessage(errorMessage(err, t('auth.error.sendCodeRetryLater'))),
                }),
            })
        } finally {
            setIsSendingCode(false)
        }
    }, [auth, email, resendSeconds, setIsCodeSent, startResendCountdown, t, translateMessage])

    /** 邮箱验证码登录：官方 data.verifyOtp 闭包 → 取 token → 换票 */
    const submitEmailCode = useCallback(async (): Promise<void> => {
        setErrors({})
        const emailParsed = emailSchema.safeParse({ email })
        if (!emailParsed.success) {
            setErrors({
                email: translateMessage(emailParsed.error.issues[0]?.message ?? t('auth.error.emailInvalid')),
            })
            return
        }
        if (!isCodeSent) {
            setErrors({ code: t('auth.error.codeNotRequested') })
            return
        }
        const parsed = emailCodeSchema.safeParse({ code: emailCode })
        if (!parsed.success) {
            setErrors({ code: translateMessage(parsed.error.issues[0]?.message ?? t('auth.error.codeRequired')) })
            return
        }
        const verify = emailOtpVerifyRef.current
        if (!verify) {
            setErrors({ code: t('auth.error.codeNotRequested') })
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
            setErrors({
                code: t('auth.error.sendCodeFailed', {
                    reason: translateMessage(errorMessage(err, t('auth.error.invalidCode'))),
                }),
            })
        } finally {
            setIsLoggingIn(false)
        }
    }, [auth, email, emailCode, finishLogin, isCodeSent, t, translateMessage])

    /** 短信发码：仅登录已有账号（shouldCreateUser=false），冷却内禁止重发 */
    const sendSmsCode = useCallback(async (): Promise<void> => {
        if (smsResendSeconds > 0) return
        setErrors({})
        const parsed = phoneSchema.safeParse({ phone })
        if (!parsed.success) {
            setErrors({ phone: translateMessage(parsed.error.issues[0]?.message ?? t('auth.error.phoneRequired')) })
            return
        }
        setIsSendingCode(true)
        try {
            const result = await sendPhoneCode(auth, phone.trim())
            if (result.error) throw result.error
            if (!result.data.verifyOtp) throw new Error(t('auth.error.otpSmsCallbackMissing'))
            smsOtpVerifyRef.current = result.data.verifyOtp
            setIsSmsCodeSent(true)
            startSmsResendCountdown(60)
            toastSuccess(t('auth.toast.smsCodeSent'))
        } catch (err) {
            setErrors({
                phone: t('auth.error.sendCodeFailed', {
                    reason: translateMessage(errorMessage(err, t('auth.error.sendCodeRetryLater'))),
                }),
            })
        } finally {
            setIsSendingCode(false)
        }
    }, [auth, phone, setIsSmsCodeSent, smsResendSeconds, startSmsResendCountdown, t, translateMessage])

    /** 短信验证码登录：官方 data.verifyOtp 闭包 → 取 token → 换票 */
    const submitSmsCode = useCallback(async (): Promise<void> => {
        setErrors({})
        const phoneParsed = phoneSchema.safeParse({ phone })
        if (!phoneParsed.success) {
            setErrors({
                phone: translateMessage(phoneParsed.error.issues[0]?.message ?? t('auth.error.phoneInvalid')),
            })
            return
        }
        if (!isSmsCodeSent) {
            setErrors({ code: t('auth.error.codeNotRequested') })
            return
        }
        const parsed = smsCodeSchema.safeParse({ code: smsCode })
        if (!parsed.success) {
            setErrors({ code: translateMessage(parsed.error.issues[0]?.message ?? t('auth.error.codeRequired')) })
            return
        }
        const verify = smsOtpVerifyRef.current
        if (!verify) {
            setErrors({ code: t('auth.error.codeNotRequested') })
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
            setErrors({
                code: t('auth.error.sendCodeFailed', {
                    reason: translateMessage(errorMessage(err, t('auth.error.invalidCode'))),
                }),
            })
        } finally {
            setIsLoggingIn(false)
        }
    }, [auth, finishLogin, isSmsCodeSent, phone, smsCode, t, translateMessage])

    /** OAuth 登录：保存待换票上下文后跳转第三方，回调后由桥接 Hook 换票并跳转 */
    const oauthLogin = useCallback(
        async (provider: OAuthProvider): Promise<void> => {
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
                setErrors({ general: t('auth.error.oauthRedirectMissing') })
            } catch (err) {
                setErrors({
                    general: t('auth.error.sendCodeFailed', {
                        reason: translateMessage(errorMessage(err, t('auth.error.sendCodeRetryLater'))),
                    }),
                })
            } finally {
                setIsLoggingIn(false)
            }
        },
        [auth, redirectTarget, t, translateMessage],
    )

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
        errors,
        isBlocked,
        blockMessage,
        isLoggingIn,
        isSendingCode,
        submit,
        submitPassword,
        sendEmailCode,
        submitEmailCode,
        sendSmsCode,
        submitSmsCode,
        oauthLogin,
    }
}
