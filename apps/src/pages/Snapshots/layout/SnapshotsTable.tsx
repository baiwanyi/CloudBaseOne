/**
 * 快照列表表格：展示快照元数据、状态标签、操作按钮与分页条。
 * 复用约定：由 SnapshotsPage 注入列表、分页与操作回调，文案与状态映射复用 Snapshots.types，
 * 格式化复用 @packages/shared-utils/format；卡片、列渲染与分页复用 @packages/components/DataTable。
 * 关键约束：仅展示快照元数据，不提供文件下载或恢复；已删除快照禁用删除按钮。
 */
'use client'

import { CardHeader, CardTitle } from '@components/ui/card'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { DataSnapshotDto } from '@packages/contracts'
import { formatFileSize, formatFileTime } from '@packages/shared-utils/format'
import type { ReactElement } from 'react'
import { SNAPSHOT_STATUS_LABELS, SNAPSHOT_TYPE_LABELS, snapshotStatusVariant } from '../Snapshots.types'

interface SnapshotsTableProps {
    list: readonly DataSnapshotDto[]
    total: number
    page: number
    totalPages: number
    isLoading: boolean
    onPageChange: (page: number) => void
    onOpenDetail: (id: number) => void
    onRequestDelete: (snapshot: DataSnapshotDto) => void
}

export const SnapshotsTable = ({
    list,
    total,
    page,
    totalPages,
    isLoading,
    onPageChange,
    onOpenDetail,
    onRequestDelete,
}: SnapshotsTableProps): ReactElement => {
    const columns: Column<DataSnapshotDto>[] = [
        { key: 'name', header: '名称', dataIndex: 'name', className: 'max-w-56 truncate' },
        {
            key: 'type',
            header: '类型',
            render: (row) => SNAPSHOT_TYPE_LABELS[row.type],
        },
        {
            key: 'status',
            header: '状态',
            render: (row) => (
                <Badge variant={snapshotStatusVariant(row.status)}>{SNAPSHOT_STATUS_LABELS[row.status]}</Badge>
            ),
        },
        {
            key: 'fileSizeBytes',
            header: '大小',
            render: (row) => formatFileSize(row.fileSizeBytes),
        },
        { key: 'createdBy', header: '创建人', dataIndex: 'createdBy', className: 'text-xs' },
        {
            key: 'createdAt',
            header: '创建时间',
            className: 'whitespace-nowrap text-xs',
            render: (row) => formatFileTime(row.createdAt),
        },
        {
            key: 'expiredAt',
            header: '过期时间',
            className: 'whitespace-nowrap text-xs',
            render: (row) => (row.expiredAt === null ? '-' : formatFileTime(row.expiredAt)),
        },
        {
            key: 'actions',
            header: '操作',
            render: (row) => (
                <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => onOpenDetail(row.id)}>
                        详情
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={row.status === 'DELETED'}
                        onClick={() => onRequestDelete(row)}
                    >
                        删除
                    </Button>
                </div>
            ),
        },
    ]

    return (
        <DataTable
            header={
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                    <CardTitle>快照列表</CardTitle>
                    <span className="text-sm text-muted-foreground">共 {total} 条</span>
                </CardHeader>
            }
            columns={columns}
            data={list}
            isLoading={isLoading}
            emptyText="暂无快照"
            page={page}
            totalPages={totalPages}
            onPageChange={onPageChange}
        />
    )
}
