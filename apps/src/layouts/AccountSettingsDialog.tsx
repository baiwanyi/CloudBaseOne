/**
 * 账号设置弹窗：只读展示当前会话的用户字段。
 * 复用约定：用户数据由顶栏从 @apps/auth/session 读取后传入；关闭状态由父组件控制。
 * 关键约束：不展示任何令牌或凭据字段；更新成功后由 onUpdate 通知父组件刷新。
 */
'use client'

import { UserRound } from 'lucide-react'
import type { SessionUser } from '@apps/auth/session'
import { Button } from '@components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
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
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>账号设置</DialogTitle>
                    <DialogDescription>当前登录账号的基本信息</DialogDescription>
                </DialogHeader>
                <div className="flex items-center gap-3 py-2">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
                        <UserRound className="size-5 text-muted-foreground" />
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
                            onUpdate()
                            onOpenChange(false)
                        }}>
                        关闭
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
