/**
 * 媒体删除确认弹窗：展示删除保护提示并触发确认回调。
 * 复用约定：弹窗状态由父级 useDeleteConfirm 管理，经 props 注入，不直接调用服务层。
 * 关键约束：删除等待态由父级汇总控制按钮禁用，失败原因由父级统一提示。
 */
'use client'

import { useTranslation } from '@apps/hooks/useTranslation'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@components/ui/alert-dialog'
import type { ReactElement } from 'react'

interface MediaDeleteConfirmProps {
    isOpen: boolean
    isDeleting: boolean
    onConfirm: () => void
    onClose: () => void
}

export function MediaDeleteConfirm({
    isOpen,
    isDeleting,
    onConfirm,
    onClose,
}: MediaDeleteConfirmProps): ReactElement {
    const { t } = useTranslation()

    return (
        <AlertDialog
            open={isOpen}
            onOpenChange={(nextOpen) => { if (!nextOpen) onClose() }}
        >
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t('common.delete')}</AlertDialogTitle>
                    <AlertDialogDescription>{t('media.deleteConfirm')}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={isDeleting}>{t('common.cancel')}</AlertDialogCancel>
                    <AlertDialogAction disabled={isDeleting} onClick={onConfirm}>{t('common.confirm')}</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )
}
