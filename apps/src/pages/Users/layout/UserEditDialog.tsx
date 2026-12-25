/**
 * 用户资料编辑弹窗：修改昵称、邮箱、手机号与头像，具备 user:manage 时可切换角色。
 * 复用约定：表单与选择控件取 @components/ui，文案经 useTranslation 读取，提交由父级 Hook 发起。
 * 关键约束：角色变更经独立的 /auth/admin/role 端点提交，不与资料编辑混写；当前登录账号禁止角色变更。
 */
'use client'

import { useState, type FormEvent, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { AdminUserItem, AdminUserUpdateInput, RoleItem } from '@packages/contracts'

interface UserEditDialogProps {
    open: boolean
    user: AdminUserItem | null
    roles: readonly RoleItem[]
    canAssignRole: boolean
    currentUid: string | undefined
    isSubmitting: boolean
    onSave: (input: AdminUserUpdateInput) => void
    onAssignRole: (uid: string, role: string) => void
    onClose: () => void
}

export function UserEditDialog({
    open,
    user,
    roles,
    canAssignRole,
    currentUid,
    isSubmitting,
    onSave,
    onAssignRole,
    onClose,
}: UserEditDialogProps): ReactElement {
    const { t } = useTranslation()
    const [nickname, setNickname] = useState(user?.nickname ?? '')
    const [email, setEmail] = useState(user?.email ?? '')
    const [phone, setPhone] = useState(user?.phone ?? '')
    const [avatar, setAvatar] = useState(user?.avatar ?? '')

    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        if (user === null) return
        onSave({
            uid: user.uid,
            nickname,
            email,
            phone,
            avatar,
        })
    }

    const isSelf = user !== null && user.uid === currentUid

    return (
        <Dialog
            open={open && user !== null}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t('users.editTitle')}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">{t('users.label.uid')}</span>
                        <Input value={user?.uid ?? ''} disabled />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">{t('users.label.nickname')}</span>
                        <Input value={nickname} maxLength={64} onChange={(event) => setNickname(event.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">{t('users.label.email')}</span>
                        <Input type="email" value={email} maxLength={128} onChange={(event) => setEmail(event.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">{t('users.label.phone')}</span>
                        <Input value={phone} maxLength={32} onChange={(event) => setPhone(event.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">{t('users.label.avatar')}</span>
                        <Input value={avatar} maxLength={512} onChange={(event) => setAvatar(event.target.value)} />
                    </div>
                    {canAssignRole && !isSelf && user !== null && (
                        <div className="flex flex-col gap-1">
                            <span className="text-sm text-muted-foreground">{t('users.label.role')}</span>
                            <Select
                                value={user.role ?? 'user'}
                                onValueChange={(next) => {
                                    if (next !== null) onAssignRole(user.uid, next)
                                }}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {roles.map((role) => (
                                        <SelectItem key={role.key} value={role.key}>
                                            {role.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                    {isSelf && <p className="text-xs text-muted-foreground">{t('users.selfProtected')}</p>}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            {t('common.cancel')}
                        </Button>
                        <Button type="submit" disabled={isSubmitting}>
                            {t('common.save')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
