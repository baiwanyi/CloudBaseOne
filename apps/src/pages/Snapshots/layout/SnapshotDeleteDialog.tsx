/**
 * 快照删除确认弹窗：二次确认后提交删除，展示删除失败原因。
 * 复用约定：由 SnapshotsPage 注入打开态与确认回调，不直接调用删除服务；确认框复用 @packages/components/AlertDialog。
 * 关键约束：删除失败时保持弹窗打开以呈现错误，提交期间禁用确认按钮防重复删除。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { AlertDialog } from '@packages/components/AlertDialog'
import type { DataSnapshotDto } from '@packages/contracts'
import type { ReactElement } from 'react'

export interface SnapshotDeleteDialogProps {
    open: boolean
    snapshot: DataSnapshotDto | null
    isSubmitting: boolean
    error: string | null
    onConfirm: () => void
    onClose: () => void
}

export const SnapshotDeleteDialog = ({
    open,
    snapshot,
    isSubmitting,
    error,
    onConfirm,
    onClose,
}: SnapshotDeleteDialogProps): ReactElement => {
    const { t } = useTranslation()
    return (
        <AlertDialog
            open={open}
            title={t('snapshots.delete.title')}
            description={t('snapshots.delete.description', { name: snapshot?.name ?? '' })}
            confirmLabel={isSubmitting ? t('snapshots.delete.confirming') : t('snapshots.delete.confirm')}
            error={error ?? undefined}
            isSubmitting={isSubmitting}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
            onConfirm={onConfirm}
        />
    )
}
