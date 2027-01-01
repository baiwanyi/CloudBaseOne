/**
 * 注册写操作 Hook：邮箱 + 密码自助注册，按官方 signUp 返回的 session 或 verifyOtp 闭包完成换票。
 * 复用约定：SDK 调用经 @apps/cloudbase 适配器，换票复用 authService.currentUser 与统一会话缓存，错误文案复用 useLoginMutations 映射；表单状态由组合器从 useRegisterQuery 注入。
 * 关键约束：密码 12-256 位且两次一致；仅在拿到有效 session 或校验验证码成功后换票；注册前校验跳转目标为站内路径。
 */
'use client'

import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { z } from 'zod'
import { readAccessToken, signUpWithPassword, verifyEmailCode, useAuth } from '@apps/cloudbase'
import { setUserInfo } from '@apps/cloudbase/session'
import { useTranslation } from '@apps/hooks'
import { authService } from '@apps/services'
import { errorMessage, resolveUid } from './useLoginMutations'
import type { RegisterErrors } from '../Auth.types'
import type { UseRegisterQueryResult } from './useRegisterQuery'
import type { V3VerifyOtpCallback } from 'cloudsdkone'

/** 注册表单校验：错误消息存 i18n key，由 hook 翻译 */
export const registerSchema = z
    .object({
        email: z.string().trim().pipe(z.email('auth.error.emailInvalid')),
        password: z.string().min(12, 'auth.error.passwordMinRegister').max(256, 'auth.error.passwordMaxRegister'),
        confirmPassword: z.string(),
    })
    .refine((value) => value.password === value.confirmPassword, {
        path: ['confirmPassword'],
        message: 'auth.error.passwordMismatch',
    })

/** useRegisterMutations 返回值 */
export interface UseRegisterMutationsResult {
    isSubmitting: boolean
    isCodeSent: boolean
    errors: RegisterErrors
    submit: () => Promise<void>
    submitCode: () => Promise<void>
}

/** 邮箱密码自助注册编排 */
export function useRegisterMutations(query: UseRegisterQueryResult): UseRegisterMutationsResult {
    const { t } = useTranslation()
    const { email, password, confirmPassword, emailCode, redirectTarget } = query
    const auth = useAuth()
    const navigate = useNavigate()
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [isCodeSent, setIsCodeSent] = useState(false)
    const [errors, setErrors] = useState<RegisterErrors>({})
    const verifyRef = useRef<V3VerifyOtpCallback | null>(null)

    /** 换票并写入业务会话，成功后跳转目标页 */
    const finishRegister = useCallback(
        async (user: unknown, accessToken: string): Promise<void> => {
            const uid = resolveUid(user)
            if (uid.length === 0) throw new Error(t('auth.error.uidMissing'))
            void uid
            const result = await authService.currentUser(accessToken)
            if (result.user.uid.length === 0) throw new Error(t('auth.error.userMissing'))
            setUserInfo({ ...result.user, permissions: result.permissions })
            navigate(redirectTarget)
        },
        [navigate, redirectTarget, t],
    )

    const submit = useCallback(async (): Promise<void> => {
        setErrors({})
        const parsed = registerSchema.safeParse({ email, password, confirmPassword })
        if (!parsed.success) {
            const next: RegisterErrors = {}
            for (const issue of parsed.error.issues) {
                const field = issue.path[0]
                if (
                    (field === 'email' || field === 'password' || field === 'confirmPassword') &&
                    next[field] === undefined
                ) {
                    next[field] = t(issue.message)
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
            throw new Error(t('auth.error.registerSessionMissing'))
        } catch (err) {
            setErrors({ general: errorMessage(err, t('auth.error.registerFailed')) })
        } finally {
            setIsSubmitting(false)
        }
    }, [auth, confirmPassword, email, finishRegister, password, t])

    const submitCode = useCallback(async (): Promise<void> => {
        setErrors({})
        if (emailCode.trim().length === 0) {
            setErrors({ code: t('auth.error.codeRequired') })
            return
        }
        const verify = verifyRef.current
        if (verify === null) {
            setErrors({ code: t('auth.error.registerBeforeCode') })
            return
        }
        setIsSubmitting(true)
        try {
            const result = await verifyEmailCode(verify, emailCode.trim())
            if (result.error) throw result.error
            const session = result.data.session
            const token =
                session?.access_token !== undefined && session.access_token.length > 0
                    ? session.access_token
                    : (await readAccessToken(auth)).accessToken
            const user = result.data.user ?? session?.user
            await finishRegister(user, token)
        } catch (err) {
            setErrors({
                code: t('auth.error.verifyFailed', {
                    reason: errorMessage(err, t('auth.error.verifyCodeRetry')),
                }),
            })
        } finally {
            setIsSubmitting(false)
        }
    }, [auth, emailCode, finishRegister, t])

    return {
        isSubmitting,
        isCodeSent,
        errors,
        submit,
        submitCode,
    }
}
