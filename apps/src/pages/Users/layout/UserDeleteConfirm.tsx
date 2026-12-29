/**
 * 用户删除确认弹窗：二次确认后提交账户删除。
 * 复用约定：由 UsersPage 注入打开态与确认回调，文案经 useTranslation 获取，确认框复用 @packages/components/AlertDialog。
 * 关键约束：删除结果由 write Hook 处理，成功后清空目标并提示；失败保留错误供页面展示。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { AlertDialog } from '@packages/components/AlertDialog'

interface UserDeleteConfirmProps {
    open: boolean
    onConfirm: () => void
    onClose: () => void
}

export const UserDeleteConfirm = ({ open, onConfirm, onClose }: UserDeleteConfirmProps): ReactElement => {
    const { t } = useTranslation()

    return (
        <AlertDialog
            open={open}
            title={t('users.deleteTitle')}
            description={t('users.deleteConfirm')}
            confirmLabel={t('common.delete')}
            isDestructive
            onOpenChange={(isOpen) => {
                if (!isOpen) onClose()
            }}
            onConfirm={onConfirm}
        />
    )
}
