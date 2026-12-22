/**
 * 修改密码 Hook：SDK 改密成功后通知后端吊销全部会话并清理本地登录态。
 * 复用约定：SDK 调用走 useAuth，会话清理走 auth/session 与 authService.passwordChanged。
 * 关键约束：改密失败不登出；改密成功即清空本地会话并跳转登录页强制重登。
 */
'use client'

import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { clearAuth } from '@apps/auth/session'
import { changePassword as updatePassword, useAuth, useSafeSignOut } from '@apps/cloudbase'
import { authService } from '@apps/services'
import { ROUTES } from '@apps/utils'

/** useChangePassword 返回值 */
export interface UseChangePasswordResult {
    isSubmitting: boolean
    changePassword: (currentPassword: string, newPassword: string) => Promise<boolean>
}

/** 改密输入校验：新密码不少于 6 位且不得与当前密码相同 */
const passwordChangeSchema = z.object({
    currentPassword: z.string().min(1, '请输入当前密码与新密码'),
    newPassword: z.string().min(6, '新密码至少需要 6 位'),
}).refine((value) => value.newPassword !== value.currentPassword, {
    message: '新密码不能与当前密码相同',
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

    const changePassword = useCallback(async (currentPassword: string, newPassword: string): Promise<boolean> => {
        const parsed = passwordChangeSchema.safeParse({ currentPassword, newPassword })
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message ?? '密码输入不合法')
            return false
        }
        setIsSubmitting(true)
        try {
            const result = await updatePassword(auth, currentPassword, newPassword)
            if (result.error) throw result.error
            await authService.passwordChanged()
            clearAuth()
            await safeSignOut()
            toast.success('密码修改成功，请重新登录')
            navigate(ROUTES.LOGIN)
            return true
        } catch (err) {
            toast.error(`密码修改失败：${errorMessage(err, '请检查当前密码是否正确')}`)
            return false
        } finally {
            setIsSubmitting(false)
        }
    }, [auth, navigate, safeSignOut])

    return { isSubmitting, changePassword }
}
