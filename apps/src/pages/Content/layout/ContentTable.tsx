/**
 * 内容列表表格：展示封面缩略图、标题、标识、发布状态开关与编辑 / 删除入口。
 * 复用约定：状态列与操作列复用 @packages/blocks/ListColumns 的 createStatusColumn / createActionsColumn，
 * 底层按钮与开关由 ListButtons 提供；卡片、列渲染、三态与分页复用 @packages/components/DataTable。
 * 关键约束：组件内不发起请求、不持有页面级状态；视图行把字符串状态映射为数值型 status 供状态列使用，
 * 发布与操作回调仍取回原始记录，避免视图字段污染业务数据。
 */
'use client'

import { IconPhoto } from '@tabler/icons-react'
import { useTranslation } from '@apps/hooks'
import { createActionsColumn, createStatusColumn } from '@packages/blocks/ListColumns'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { AdminPostItem } from '@packages/contracts'
import type { ReactElement, ReactNode } from 'react'

interface ContentTableProps {
    children?: ReactNode
    list: readonly AdminPostItem[]
    isLoading: boolean
    page?: number
    totalPages?: number
    onPageChange?: (page: number) => void
    onEdit: (item: AdminPostItem) => void
    onPublish: (item: AdminPostItem) => void
    onDelete: (item: AdminPostItem) => void
}

/** 视图行：状态列要求 status 为数值，source 保留原始记录供操作回调使用 */
interface ContentRow extends Omit<AdminPostItem, 'status'> {
    status: number
    source: AdminPostItem
}

export function ContentTable({
    children,
    list,
    isLoading,
    page,
    totalPages,
    onPageChange,
    onEdit,
    onPublish,
    onDelete,
}: ContentTableProps): ReactElement {
    const { t } = useTranslation()
    const rows: ContentRow[] = list.map((item) => ({
        ...item,
        status: item.status === 'published' ? 1 : 0,
        source: item,
    }))
    const statusColumn = createStatusColumn<ContentRow>((id) => {
        const row = rows.find((candidate) => candidate.id === id)
        if (row !== undefined) onPublish(row.source)
    })
    const actionsColumn = createActionsColumn<ContentRow>(
        (row) => onEdit(row.source),
        (row) => onDelete(row.source),
    )
    const columns: Column<ContentRow>[] = [
        {
            key: 'thumbnail',
            header: t('content.label.thumbnail'),
            width: 64,
            render: (row) => (
                <div className="flex size-10 items-center justify-center overflow-hidden rounded-md border border-border bg-secondary">
                    {row.thumbnail === '' ? (
                        <IconPhoto className="size-4 text-muted-foreground" aria-hidden="true" />
                    ) : (
                        <img src={row.thumbnail} alt="" className="size-full object-cover" loading="lazy" />
                    )}
                </div>
            ),
        },
        { key: 'title', header: t('content.label.title'), dataIndex: 'title' },
        { key: 'slug', header: t('content.label.slug'), dataIndex: 'slug', className: 'font-mono text-sm' },
        statusColumn,
        actionsColumn,
    ]

    return (
        <DataTable
            columns={columns}
            data={rows}
            isLoading={isLoading}
            page={page}
            totalPages={totalPages}
            onPageChange={onPageChange}
        >
            {children}
        </DataTable>
    )
}
