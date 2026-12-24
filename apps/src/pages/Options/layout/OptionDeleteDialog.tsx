/**
 * 系统配置删除确认弹窗：展示不可撤销提示与删除失败原因。
 * 复用约定：由 OptionsPage 注入打开态与确认回调，不直接调用删除服务。
 * 关键约束：删除失败时保持弹窗打开以呈现错误，提交期间禁用确认按钮防重复删除。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@components/ui/alert-dialog'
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
        <AlertDialog open={open} onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t('common.delete')}</AlertDialogTitle>
                    <AlertDialogDescription>{t('options.deleteConfirm')}</AlertDialogDescription>
                </AlertDialogHeader>
                {error && <p className="text-sm text-destructive">{error}</p>}
                <AlertDialogFooter>
                    <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                    <AlertDialogAction disabled={isSubmitting} onClick={onConfirm}>
                        {t('common.confirm')}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )
}
