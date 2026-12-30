/**
 * 快照详情弹窗：展示单条快照的元数据、对象键与过期时间。
 * 复用约定：详情数据与加载状态由 SnapshotsPage 注入，标签映射复用 Snapshots.types，弹窗复用 @packages/components/Dialog。
 * 关键约束：只渲染服务端返回的元数据，不提供快照文件内容下载或恢复入口。
 */
'use client'

import { type ReactElement } from 'react'
import { Skeleton } from '@components/ui/skeleton'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { Dialog } from '@packages/components/Dialog'
import type { DataSnapshotDto } from '@packages/contracts'
import { formatFileSize, formatFileTime } from '@packages/shared-utils/format'
import { SNAPSHOT_STATUS_LABELS, SNAPSHOT_TYPE_LABELS } from '../Snapshots.types'

export interface SnapshotDetailDialogProps {
    open: boolean
    detail: DataSnapshotDto | null
    isLoading: boolean
    error: string | null
    onClose: () => void
}

export const SnapshotDetailDialog = ({
    open,
    detail,
    isLoading,
    error,
    onClose,
}: SnapshotDetailDialogProps): ReactElement => (
    <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
        title={`快照详情${detail === null ? '' : ` - #${detail.id}`}`}
        className="sm:max-w-2xl"
        footerActions={
            <Button variant="outline" onClick={onClose}>
                关闭
            </Button>
        }
    >
        {error !== null && <Alert title={error} variant="destructive" />}
        {isLoading ? (
            <Skeleton className="h-32 w-full" />
        ) : detail === null ? (
            <p className="py-4 text-center text-sm text-muted-foreground">暂无快照详情</p>
        ) : (
            <div className="grid gap-2 text-sm md:grid-cols-2">
                <span>名称：{detail.name}</span>
                <span>类型：{SNAPSHOT_TYPE_LABELS[detail.type]}</span>
                <span>状态：{SNAPSHOT_STATUS_LABELS[detail.status]}</span>
                <span>大小：{formatFileSize(detail.fileSizeBytes)}</span>
                <span>创建人：{detail.createdBy ?? '-'}</span>
                <span>创建时间：{formatFileTime(detail.createdAt)}</span>
                <span>过期时间：{detail.expiredAt === null ? '-' : formatFileTime(detail.expiredAt)}</span>
                <span>对象键：{detail.storageKey ?? '-'}</span>
                <span className="md:col-span-2">描述：{detail.description ?? '-'}</span>
            </div>
        )}
    </Dialog>
)
