/**
 * 快照列表表格：展示快照元数据、状态标签、操作按钮与分页条。
 * 复用约定：由 SnapshotsPage 注入列表、分页与操作回调，文案与状态映射复用 Snapshots.types，
 * 格式化复用 @packages/shared-utils/format；卡片、列渲染与分页复用 @packages/components/DataTable。
 * 关键约束：仅展示快照元数据，不提供文件下载或恢复；已删除快照禁用删除按钮。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import { DataTable, DataTableAction, DataTableTitle } from '@packages/components/DataTable'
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
    const { t } = useTranslation()
    const columns: Column<DataSnapshotDto>[] = [
        { key: 'name', header: t('common.name'), dataIndex: 'name', className: 'max-w-56 truncate' },
        {
            key: 'type',
            header: t('common.type'),
            render: (row) => t(SNAPSHOT_TYPE_LABELS[row.type]),
        },
        {
            key: 'status',
            header: t('common.status'),
            render: (row) => (
                <Badge variant={snapshotStatusVariant(row.status)}>{t(SNAPSHOT_STATUS_LABELS[row.status])}</Badge>
            ),
        },
        {
            key: 'fileSizeBytes',
            header: t('common.size'),
            render: (row) => formatFileSize(row.fileSizeBytes),
        },
        { key: 'createdBy', header: t('common.createdBy'), dataIndex: 'createdBy', className: 'text-xs' },
        {
            key: 'createdAt',
            header: t('common.createdAt'),
            className: 'whitespace-nowrap text-xs',
            render: (row) => formatFileTime(row.createdAt),
        },
        {
            key: 'expiredAt',
            header: t('common.expiresAt'),
            className: 'whitespace-nowrap text-xs',
            render: (row) => (row.expiredAt === null ? '-' : formatFileTime(row.expiredAt)),
        },
        {
            key: 'actions',
            header: t('common.operation'),
            render: (row) => (
                <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => onOpenDetail(row.id)}>
                        {t('common.details')}
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={row.status === 'DELETED'}
                        onClick={() => onRequestDelete(row)}
                    >
                        {t('common.delete')}
                    </Button>
                </div>
            ),
        },
    ]

    return (
        <DataTable
            columns={columns}
            data={list}
            isLoading={isLoading}
            emptyText={t('snapshots.table.empty')}
            page={page}
            totalPages={totalPages}
            onPageChange={onPageChange}
        >
            <DataTableTitle>{t('snapshots.table.title')}</DataTableTitle>
            <DataTableAction className="self-center">
                <span className="text-sm text-muted-foreground">{t('common.count', { total })}</span>
            </DataTableAction>
        </DataTable>
    )
}
