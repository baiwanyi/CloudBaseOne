/**
 * 注册编排 Hook：邮箱 + 密码自助注册，按官方 signUp 返回的 session 或 verifyOtp 闭包完成换票。
 * 复用约定：SDK 调用经 @apps/cloudbase 适配器，换票复用 authService.cloudbaseLogin 与统一会话缓存，错误文案复用 useLogin 映射。
 * 关键约束：密码 12-256 位且两次一致；仅在拿到有效 session 或校验验证码成功后换票；注册前校验跳转目标为站内路径。
 */
'use client'

import { useCallback, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { z } from 'zod'
import { readAccessToken, signUpWithPassword, verifyEmailCode, useAuth } from '@apps/cloudbase'
import { safeRedirectTarget } from '@apps/cloudbase/OAuthSessionBridge'
import { setUserInfo } from '@apps/cloudbase/session'
import { authService } from '@apps/services'
import { setCsrfToken } from '@apps/utils'
import { errorMessage, resolveUid } from './useLogin'
import type { V3VerifyOtpCallback } from 'cloudsdkone'

/** 注册表单校验：邮箱合法、密码 12-256 位且两次输入一致 */
export const registerSchema = z.object({
    email: z.string().trim().pipe(z.email('请输入正确的邮箱地址')),
    password: z.string().min(12, '密码至少需要 12 位').max(256, '密码不超过 256 位'),
    confirmPassword: z.string(),
}).refine((value) => value.password === value.confirmPassword, {
    path: ['confirmPassword'],
    message: '两次输入的密码不一致',
})

/** 注册表单字段错误 */
export interface RegisterErrors {
    email?: string
    password?: string
    confirmPassword?: string
    code?: string
    general?: string
}

/** useRegister 返回值 */
export interface UseRegisterResult {
    email: string
    setEmail: (value: string) => void
    password: string
    setPassword: (value: string) => void
    confirmPassword: string
    setConfirmPassword: (value: string) => void
    emailCode: string
    setEmailCode: (value: string) => void
    isSubmitting: boolean
    isCodeSent: boolean
    errors: RegisterErrors
    submit: () => Promise<void>
    submitCode: () => Promise<void>
}

/** 邮箱密码自助注册编排 */
export function useRegister(): UseRegisterResult {
    const auth = useAuth()
    const navigate = useNavigate()
    const [searchParams] = useSearchParams()
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')
    const [emailCode, setEmailCode] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [isCodeSent, setIsCodeSent] = useState(false)
    const [errors, setErrors] = useState<RegisterErrors>({})
    const verifyRef = useRef<V3VerifyOtpCallback | null>(null)

    const redirectTarget = safeRedirectTarget(searchParams.get('redirect_to'))

    /** 换票并写入业务会话，成功后跳转目标页 */
    const finishRegister = useCallback(async (user: unknown, accessToken: string): Promise<void> => {
        const uid = resolveUid(user)
        if (uid.length === 0) throw new Error('CloudBase 未返回有效的用户标识')
        const result = await authService.cloudbaseLogin({ uid, provider: 'email' }, accessToken)
        if (result.csrfToken.length === 0 || result.user.uid.length === 0) throw new Error('后端未签发登录会话')
        setCsrfToken(result.csrfToken)
        setUserInfo({ ...result.user })
        navigate(redirectTarget)
    }, [navigate, redirectTarget])

    const submit = useCallback(async (): Promise<void> => {
        setErrors({})
        const parsed = registerSchema.safeParse({ email, password, confirmPassword })
        if (!parsed.success) {
            const next: RegisterErrors = {}
            for (const issue of parsed.error.issues) {
                const field = issue.path[0]
                if ((field === 'email' || field === 'password' || field === 'confirmPassword') && next[field] === undefined) {
                    next[field] = issue.message
                }
            }
            setErrors(next)
            return
        }
        setIsSubmitting(true)
        try {
            const result = await signUpWithPassword(auth, { email: email.trim(), password })
            if (result.error) throw result.error
            if (result.data.session?.access_token !== undefined && result.data.session.access_token.length > 0) {
                await finishRegister(result.data.session.user, result.data.session.access_token)
                return
            }
            if (result.data.verifyOtp !== undefined) {
                verifyRef.current = result.data.verifyOtp
                setIsCodeSent(true)
                return
            }
            throw new Error('注册结果缺少会话或验证方式')
        } catch (err) {
            setErrors({ general: errorMessage(err, '注册失败，请稍后重试') })
        } finally {
            setIsSubmitting(false)
        }
    }, [auth, confirmPassword, email, finishRegister, password])

    const submitCode = useCallback(async (): Promise<void> => {
        setErrors({})
        if (emailCode.trim().length === 0) {
            setErrors({ code: '请输入验证码' })
            return
        }
        const verify = verifyRef.current
        if (verify === null) {
            setErrors({ code: '请先完成注册以获取验证码' })
            return
        }
        setIsSubmitting(true)
        try {
            const result = await verifyEmailCode(verify, emailCode.trim())
            if (result.error) throw result.error
            const session = result.data.session
            const token = session?.access_token !== undefined && session.access_token.length > 0
                ? session.access_token
                : (await readAccessToken(auth)).accessToken
            const user = result.data.user ?? session?.user
            await finishRegister(user, token)
        } catch (err) {
            setErrors({ code: `注册验证失败：${errorMessage(err, '验证码无效')}` })
        } finally {
            setIsSubmitting(false)
        }
    }, [auth, emailCode, finishRegister])

    return {
        email,
        setEmail,
        password,
        setPassword,
        confirmPassword,
        setConfirmPassword,
        emailCode,
        setEmailCode,
        isSubmitting,
        isCodeSent,
        errors,
        submit,
        submitCode,
    }
}
