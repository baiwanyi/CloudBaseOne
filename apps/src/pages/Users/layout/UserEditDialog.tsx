/**
 * 租户用户编辑弹窗：受控展示昵称输入并在具备 system:user 权限时切换固定角色。
 * 复用约定：表单状态与提交由 useUsersMutations 经 props 注入，表单与选择控件取 @components/ui，文案经 useTranslation 读取。
 * 关键约束：角色变更经独立 /auth/admin/role/assign 端点提交；当前登录账号禁止角色变更；不采集邮箱/手机号等未授权字段。
 */
'use client'

import { useMemo, type FormEvent, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { AdminUserItem, RoleItem } from '@packages/contracts'
import { USER_NICKNAME_MAX_LENGTH, type UserFormData } from '../Users.types'

interface UserEditDialogProps {
    open: boolean
    user: AdminUserItem | null
    formData: UserFormData
    onFormChange: (formData: UserFormData) => void
    roles: readonly RoleItem[]
    canAssignRole: boolean
    currentUid: string | undefined
    isSubmitting: boolean
    error: string | null
    onSave: () => void
    onAssignRole: (uid: string, role: string) => void
    onClose: () => void
}

export function UserEditDialog({
    open,
    user,
    formData,
    onFormChange,
    roles,
    canAssignRole,
    currentUid,
    isSubmitting,
    error,
    onSave,
    onAssignRole,
    onClose,
}: UserEditDialogProps): ReactElement {
    const { t } = useTranslation()
    const roleItems = useMemo(() => roles.map((role) => ({ value: role.key, label: role.name })), [roles])

    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        onSave()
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
                        <Input
                            value={formData.nickname}
                            maxLength={USER_NICKNAME_MAX_LENGTH}
                            onChange={(event) => onFormChange({ ...formData, nickname: event.target.value })}
                        />
                    </div>
                    {canAssignRole && !isSelf && user !== null && (
                        <div className="flex flex-col gap-1">
                            <span className="text-sm text-muted-foreground">{t('users.label.role')}</span>
                            <Select
                                items={roleItems}
                                value={user.role ?? 'support'}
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
                    {error !== null && <p className="text-sm text-destructive">{error}</p>}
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
