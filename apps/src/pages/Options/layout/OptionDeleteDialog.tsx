/**
 * 系统配置删除确认弹窗：展示不可撤销提示与删除失败原因。
 * 复用约定：由 OptionsPage 注入打开态与确认回调，不直接调用删除服务；确认框复用 @packages/components/AlertDialog。
 * 关键约束：删除失败时保持弹窗打开以呈现错误，提交期间禁用确认按钮防重复删除。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { AlertDialog } from '@packages/components/AlertDialog'
import type { ReactElement } from 'react'

interface OptionDeleteDialogProps {
    open: boolean
    error: string | null
    isSubmitting: boolean
    onConfirm: () => void
    onClose: () => void
}

export const OptionDeleteDialog = ({
    open,
    error,
    isSubmitting,
    onConfirm,
    onClose,
}: OptionDeleteDialogProps): ReactElement => {
    const { t } = useTranslation()

    return (
        <AlertDialog
            open={open}
            title={t('common.delete')}
            description={t('options.deleteConfirm')}
            confirmLabel={t('common.confirm')}
            cancelLabel={t('common.cancel')}
            error={error ?? undefined}
            isSubmitting={isSubmitting}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
            onConfirm={onConfirm}
        />
    )
}
