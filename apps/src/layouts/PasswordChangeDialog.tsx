/**
 * 修改密码弹窗：校验两次输入后调用 useChangePassword，成功后由 Hook 统一登出跳转。
 * 复用约定：改密逻辑集中在 useChangePassword，本组件只负责表单与校验提示。
 * 关键约束：提交中禁止关闭弹窗；成功后由 Hook 清理会话并跳转登录页。
 */
'use client'

import { useState, type FormEvent, type ReactElement } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { useChangePassword } from '@apps/hooks'
import { Button } from '@components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import { Input } from '@components/ui/input'

interface PasswordChangeDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
}

/** 确认密码校验：两次输入必须一致 */
const confirmPasswordSchema = z.object({
    newPassword: z.string(),
    confirmPassword: z.string(),
}).refine((value) => value.newPassword === value.confirmPassword, {
    message: '两次输入的新密码不一致',
})

export function PasswordChangeDialog({ open, onOpenChange }: PasswordChangeDialogProps): ReactElement {
    const { isSubmitting, changePassword } = useChangePassword()
    const [currentPassword, setCurrentPassword] = useState('')
    const [newPassword, setNewPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')

    const reset = (): void => {
        setCurrentPassword('')
        setNewPassword('')
        setConfirmPassword('')
    }

    const handleOpenChange = (nextOpen: boolean): void => {
        if (isSubmitting) return
        if (!nextOpen) reset()
        onOpenChange(nextOpen)
    }

    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        const parsed = confirmPasswordSchema.safeParse({ newPassword, confirmPassword })
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message ?? '两次输入的新密码不一致')
            return
        }
        void changePassword(currentPassword, newPassword).then((ok) => {
            if (ok) {
                reset()
                onOpenChange(false)
            }
        })
    }

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>修改密码</DialogTitle>
                    <DialogDescription>修改成功后所有登录会话将失效，需要重新登录</DialogDescription>
                </DialogHeader>
                <form className="flex flex-col gap-3 py-2" onSubmit={handleSubmit}>
                    <Input
                        type="password"
                        placeholder="当前密码"
                        value={currentPassword}
                        onChange={(event) => setCurrentPassword(event.target.value)}
                        autoComplete="current-password"
                        disabled={isSubmitting}
                        required
                    />
                    <Input
                        type="password"
                        placeholder="新密码（至少 6 位）"
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        autoComplete="new-password"
                        disabled={isSubmitting}
                        required
                    />
                    <Input
                        type="password"
                        placeholder="确认新密码"
                        value={confirmPassword}
                        onChange={(event) => setConfirmPassword(event.target.value)}
                        autoComplete="new-password"
                        disabled={isSubmitting}
                        required
                    />
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={isSubmitting}
                            onClick={() => handleOpenChange(false)}>
                            取消
                        </Button>
                        <Button type="submit" disabled={isSubmitting}>
                            {isSubmitting ? '修改中...' : '确认修改'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
