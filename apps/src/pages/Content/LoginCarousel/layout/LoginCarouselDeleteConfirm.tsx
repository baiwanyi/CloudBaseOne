/**
 * 轮播文章删除确认弹窗：展示不可撤销提示并触发删除回调。
 * 复用约定：由页面注入待删除目标与回调，文案取自国际化词条。
 * 关键约束：无目标时弹窗关闭；删除期间禁用确认按钮防重入。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@components/ui/alert-dialog'
import type { AdminCarouselItem } from '@packages/contracts'
import type { ReactElement } from 'react'

interface LoginCarouselDeleteConfirmProps {
    target: AdminCarouselItem | null
    isDeleting: boolean
    onOpenChange: (open: boolean) => void
    onConfirm: () => void
}

export function LoginCarouselDeleteConfirm({
    target,
    isDeleting,
    onOpenChange,
    onConfirm,
}: LoginCarouselDeleteConfirmProps): ReactElement {
    const { t } = useTranslation()
    return (
        <AlertDialog open={target !== null} onOpenChange={onOpenChange}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t('common.delete')}</AlertDialogTitle>
                    <AlertDialogDescription>{t('content.deleteConfirm')}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                    <AlertDialogAction disabled={isDeleting} onClick={onConfirm}>{t('common.confirm')}</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )
}
