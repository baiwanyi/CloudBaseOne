/**
 * 修改密码弹窗：先获取验证码，再用 nonce 与新密码提交改密。
 * 复用约定：改密逻辑集中在 useChangePassword，本组件只负责表单与校验提示。
 * 关键约束：提交中禁止关闭弹窗；成功后由 Hook 清理会话并跳转登录页。
 */
'use client'

import { useState, type ReactElement, type SubmitEvent } from 'react'
import { z } from 'zod'
import { useChangePassword } from '@apps/pages/Auth/hook/useChangePassword'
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
import { toastFailure } from '@packages/components/Toast'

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
    const { isSubmitting, isSendingNonce, sendNonce, changePassword } = useChangePassword()
    const [nonce, setNonce] = useState('')
    const [newPassword, setNewPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')

    const reset = (): void => {
        setNonce('')
        setNewPassword('')
        setConfirmPassword('')
    }

    const handleOpenChange = (nextOpen: boolean): void => {
        if (isSubmitting) return
        if (!nextOpen) reset()
        onOpenChange(nextOpen)
    }

    const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        const parsed = confirmPasswordSchema.safeParse({ newPassword, confirmPassword })
        if (!parsed.success) {
            toastFailure(parsed.error.issues[0]?.message ?? '两次输入的新密码不一致')
            return
        }
        void changePassword(nonce, newPassword).then((ok) => {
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
                    <div className="flex gap-2">
                        <Input
                            className="flex-1"
                            inputMode="numeric"
                            placeholder="验证码"
                            value={nonce}
                            onChange={(event) => setNonce(event.target.value)}
                            autoComplete="one-time-code"
                            disabled={isSubmitting}
                            required
                        />
                        <Button
                            type="button"
                            variant="outline"
                            disabled={isSendingNonce || isSubmitting}
                            onClick={() => void sendNonce()}
                        >
                            {isSendingNonce ? '发送中...' : '获取验证码'}
                        </Button>
                    </div>
                    <Input
                        type="password"
                        placeholder="新密码（至少 12 位）"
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
