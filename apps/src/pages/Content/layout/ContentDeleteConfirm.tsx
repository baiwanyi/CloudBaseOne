/**
 * 内容删除确认弹窗：展示不可撤销提示并触发删除回调。
 * 复用约定：由 ContentPage 注入待删除目标与回调，确认文案取自国际化词条。
 * 关键约束：无目标时弹窗关闭；删除期间禁用确认按钮防重入。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { AlertDialog } from '@packages/components/AlertDialog'
import type { AdminPostItem } from '@packages/contracts'
import type { ReactElement } from 'react'

interface ContentDeleteConfirmProps {
    target: AdminPostItem | null
    isDeleting: boolean
    onOpenChange: (open: boolean) => void
    onConfirm: () => void
}

export function ContentDeleteConfirm({
    target,
    isDeleting,
    onOpenChange,
    onConfirm,
}: ContentDeleteConfirmProps): ReactElement {
    const { t } = useTranslation()
    return (
        <AlertDialog
            open={target !== null}
            title={t('common.delete')}
            description={t('content.deleteConfirm')}
            confirmLabel={t('common.confirm')}
            isSubmitting={isDeleting}
            onOpenChange={onOpenChange}
            onConfirm={onConfirm}
        />
    )
}
