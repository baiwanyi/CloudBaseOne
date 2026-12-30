/**
 * 快照删除确认弹窗：二次确认后提交删除，展示删除失败原因。
 * 复用约定：由 SnapshotsPage 注入打开态与确认回调，不直接调用删除服务；确认框复用 @packages/components/AlertDialog。
 * 关键约束：删除失败时保持弹窗打开以呈现错误，提交期间禁用确认按钮防重复删除。
 */
'use client'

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
}: SnapshotDeleteDialogProps): ReactElement => (
    <AlertDialog
        open={open}
        title="删除快照"
        description={`确定删除快照「${snapshot?.name ?? ''}」吗？删除后快照对象不可恢复。`}
        confirmLabel={isSubmitting ? '删除中...' : '确认删除'}
        error={error ?? undefined}
        isSubmitting={isSubmitting}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
        onConfirm={onConfirm}
    />
)
