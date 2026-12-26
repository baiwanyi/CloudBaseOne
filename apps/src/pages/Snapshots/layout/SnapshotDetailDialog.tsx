/**
 * 快照详情弹窗：展示单条快照的元数据、对象键与过期时间。
 * 复用约定：详情数据与加载状态由 SnapshotsPage 注入，弹窗与骨架复用 shadcn 组件。
 * 关键约束：只渲染服务端返回的元数据，不提供快照文件内容下载或恢复入口。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Skeleton } from '@components/ui/skeleton'
import type { DataSnapshotDto, SnapshotStatus, SnapshotType } from '@packages/contracts'
import type { ReactElement } from 'react'
import { formatFileSize, formatFileTime } from '../../../../../modules/file/format'

const TYPE_LABELS: Readonly<Record<SnapshotType, string>> = { MANUAL: '手动', DAILY: '每日' }

const STATUS_LABELS: Readonly<Record<SnapshotStatus, string>> = {
    CREATING: '创建中',
    READY: '就绪',
    FAILED: '失败',
    DELETED: '已删除',
}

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
    >
        <DialogContent className="max-w-2xl">
            <DialogHeader>
                <DialogTitle>快照详情{detail === null ? '' : ` - #${detail.id}`}</DialogTitle>
            </DialogHeader>
            {error !== null && <p className="text-sm text-destructive">{error}</p>}
            {isLoading ? (
                <Skeleton className="h-32 w-full" />
            ) : detail === null ? (
                <p className="py-4 text-center text-sm text-muted-foreground">暂无快照详情</p>
            ) : (
                <div className="grid gap-2 text-sm md:grid-cols-2">
                    <span>名称：{detail.name}</span>
                    <span>类型：{TYPE_LABELS[detail.type]}</span>
                    <span>状态：{STATUS_LABELS[detail.status]}</span>
                    <span>大小：{formatFileSize(detail.fileSizeBytes)}</span>
                    <span>创建人：{detail.createdBy ?? '-'}</span>
                    <span>创建时间：{formatFileTime(detail.createdAt)}</span>
                    <span>过期时间：{detail.expiredAt === null ? '-' : formatFileTime(detail.expiredAt)}</span>
                    <span>对象键：{detail.storageKey ?? '-'}</span>
                    <span className="md:col-span-2">描述：{detail.description ?? '-'}</span>
                </div>
            )}
            <div className="flex justify-end">
                <Button variant="outline" onClick={onClose}>
                    关闭
                </Button>
            </div>
        </DialogContent>
    </Dialog>
)
