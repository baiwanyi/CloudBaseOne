/**
 * 修改密码 Hook：调用官方 reauthenticate 发送验证码，再用 data.updateUser 闭包更新密码并清理会话。
 * 复用约定：SDK 调用走 useAuth，会话清理走 cloudbase/session 与 authService.passwordChanged。
 * 关键约束：改密失败不登出；改密成功即清理本地会话，联动吊销失败时告警并强制重登，不误报改密失败。
 */
'use client'

import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { z } from 'zod'
import { confirmPasswordChange, requestPasswordNonce, useAuth, useSafeSignOut } from '@apps/cloudbase'
import { clearAuth } from '@apps/cloudbase/session'
import { useTranslation } from '@apps/hooks'
import { ROUTES } from '@apps/utils'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { V3UpdatePasswordCallback } from 'cloudsdkone'

/** useChangePassword 返回值 */
export interface UseChangePasswordResult {
    isSubmitting: boolean
    isSendingNonce: boolean
    sendNonce: () => Promise<void>
    changePassword: (nonce: string, newPassword: string) => Promise<boolean>
}

/** 改密输入校验：错误消息存 i18n key，由 hook 翻译 */
const passwordChangeSchema = z.object({
    nonce: z.string().trim().min(1, 'auth.error.codeRequired'),
    newPassword: z.string().min(12, 'auth.error.passwordMin').max(256, 'auth.error.passwordMax'),
})

/** 从错误对象提取可展示文案 */
function errorMessage(err: unknown, fallback: string): string {
    if (err instanceof Error && err.message.length > 0) return err.message
    if (typeof err === 'object' && err !== null) {
        const value: unknown = Reflect.get(err, 'message')
        if (typeof value === 'string' && value.length > 0) return value
    }
    return fallback
}

/** 修改密码编排 */
export function useChangePassword(): UseChangePasswordResult {
    const { t } = useTranslation()
    const auth = useAuth()
    const safeSignOut = useSafeSignOut()
    const navigate = useNavigate()
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [isSendingNonce, setIsSendingNonce] = useState(false)
    const updatePasswordRef = useRef<V3UpdatePasswordCallback | null>(null)

    const sendNonce = useCallback(async (): Promise<void> => {
        setIsSendingNonce(true)
        try {
            const result = await requestPasswordNonce(auth)
            if (result.error) throw result.error
            if (!result.data.updateUser) throw new Error(t('auth.error.reauthCallbackMissing'))
            updatePasswordRef.current = result.data.updateUser
            toastSuccess(t('auth.toast.codeSent'))
        } catch (err) {
            toastFailure(
                t('auth.error.passwordChangeCodeFailed', {
                    reason: errorMessage(err, t('auth.error.passwordChangeCodeRetry')),
                }),
            )
        } finally {
            setIsSendingNonce(false)
        }
    }, [auth, t])

    const changePassword = useCallback(
        async (nonce: string, newPassword: string): Promise<boolean> => {
            const parsed = passwordChangeSchema.safeParse({ nonce, newPassword })
            if (!parsed.success) {
                toastFailure(t(parsed.error.issues[0]?.message ?? t('auth.error.invalidCode')))
                return false
            }
            const updater = updatePasswordRef.current
            if (!updater) {
                toastFailure(t('auth.error.codeNotRequested'))
                return false
            }
            setIsSubmitting(true)
            try {
                const result = await confirmPasswordChange(updater, {
                    nonce: parsed.data.nonce,
                    password: parsed.data.newPassword,
                })
                if (result.error) throw result.error
                clearAuth()
                await safeSignOut()
                toastSuccess(t('auth.toast.passwordChanged'))
                navigate(ROUTES.LOGIN)
                return true
            } catch (err) {
                toastFailure(
                    t('auth.error.passwordChangeFailed', {
                        reason: errorMessage(err, t('auth.error.passwordChangeRetry')),
                    }),
                )
                return false
            } finally {
                setIsSubmitting(false)
            }
        },
        [navigate, safeSignOut, t],
    )

    return { isSubmitting, isSendingNonce, sendNonce, changePassword }
}
