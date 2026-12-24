/**
 * 修改密码 Hook：调用官方 reauthenticate 发送验证码，再用 data.updateUser 闭包更新密码并清理会话。
 * 复用约定：SDK 调用走 useAuth，会话清理走 cloudbase/session 与 authService.passwordChanged。
 * 关键约束：改密失败不登出；改密成功即清理本地会话，联动吊销失败时告警并强制重登，不误报改密失败。
 */
'use client'

import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { confirmPasswordChange, readAccessToken, requestPasswordNonce, useAuth, useSafeSignOut } from '@apps/cloudbase'
import { clearAuth } from '@apps/cloudbase/session'
import { authService } from '@apps/services'
import { ROUTES } from '@apps/utils'
import type { V3UpdatePasswordCallback } from 'cloudsdkone'

/** useChangePassword 返回值 */
export interface UseChangePasswordResult {
    isSubmitting: boolean
    isSendingNonce: boolean
    sendNonce: () => Promise<void>
    changePassword: (nonce: string, newPassword: string) => Promise<boolean>
}

/** 改密输入校验：验证码非空且新密码 12-256 位 */
const passwordChangeSchema = z.object({
    nonce: z.string().trim().min(1, '请输入验证码'),
    newPassword: z.string().min(12, '新密码至少需要 12 位').max(256, '新密码不超过 256 位'),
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
            if (!result.data.updateUser) throw new Error('未获取到重新认证回调')
            updatePasswordRef.current = result.data.updateUser
            toast.success('验证码已发送，请查收邮件或短信')
        } catch (err) {
            toast.error(`验证码发送失败：${errorMessage(err, '请稍后重试')}`)
        } finally {
            setIsSendingNonce(false)
        }
    }, [auth])

    const changePassword = useCallback(async (nonce: string, newPassword: string): Promise<boolean> => {
        const parsed = passwordChangeSchema.safeParse({ nonce, newPassword })
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message ?? '密码输入不合法')
            return false
        }
        const updater = updatePasswordRef.current
        if (!updater) {
            toast.error('请先获取验证码')
            return false
        }
        setIsSubmitting(true)
        try {
            const result = await confirmPasswordChange(updater, {
                nonce: parsed.data.nonce,
                password: parsed.data.newPassword,
            })
            if (result.error) throw result.error
            // 先调用服务端改密联动（依赖当前 CSRF 头与 Bearer），再清理本地会话与 CSRF
            let isRevoked = true
            try {
                const token = await readAccessToken(auth)
                await authService.passwordChanged(token.accessToken)
            } catch (err) {
                isRevoked = false
                console.warn('[ChangePassword] 服务端会话联动吊销失败', err)
            }
            clearAuth()
            await safeSignOut()
            toast.success(isRevoked ? '密码修改成功，请重新登录' : '密码已修改，但会话吊销失败，请重新登录')
            navigate(ROUTES.LOGIN)
            return true
        } catch (err) {
            toast.error(`密码修改失败：${errorMessage(err, '请检查验证码是否正确')}`)
            return false
        } finally {
            setIsSubmitting(false)
        }
    }, [auth, navigate, safeSignOut])

    return { isSubmitting, isSendingNonce, sendNonce, changePassword }
}
