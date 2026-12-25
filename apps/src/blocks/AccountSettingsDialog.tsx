/**
 * 账号设置弹窗：展示当前会话的用户字段，并提供修改密码入口。
 * 复用约定：用户数据由顶栏从 @apps/cloudbase/session 读取后传入；改密弹窗由 useChangePassword 编排。
 * 关键约束：不展示任何令牌或凭据字段；更新成功后由 onUpdate 通知父组件刷新。
 */
'use client'

import { IconUserCircle } from '@tabler/icons-react'
import { useState } from 'react'
import type { SessionUser } from '@apps/cloudbase/session'
import { Button } from '@components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import { PasswordChangeDialog } from './PasswordChangeDialog'
import type { ReactElement } from 'react'

interface AccountSettingsDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    user: SessionUser | null
    onUpdate: () => void
}

export function AccountSettingsDialog({
    open,
    onOpenChange,
    user,
    onUpdate,
}: AccountSettingsDialogProps): ReactElement {
    const [isPasswordOpen, setPasswordOpen] = useState(false)

    return (
        <>
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>账号设置</DialogTitle>
                        <DialogDescription>当前登录账号的基本信息</DialogDescription>
                    </DialogHeader>
                    <div className="flex items-center gap-3 py-2">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
                            <IconUserCircle className="size-5 text-muted-foreground" />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                            <p className="truncate text-sm font-medium">
                                {user?.nickname ?? '管理员'}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                                {user?.role ?? '未设置角色'}
                            </p>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button
                            variant="outline"
                            onClick={() => {
                                onOpenChange(false)
                                setPasswordOpen(true)
                            }}>
                            修改密码
                        </Button>
                        <Button
                            variant="outline"
                            onClick={() => {
                                onUpdate()
                                onOpenChange(false)
                            }}>
                            关闭
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <PasswordChangeDialog open={isPasswordOpen} onOpenChange={setPasswordOpen} />
        </>
    )
}
