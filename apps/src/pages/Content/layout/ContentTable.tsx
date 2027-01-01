/**
 * 内容列表表格：展示封面缩略图、标题、分类、发布时间、发布状态开关与预览 / 编辑 / 删除入口。
 * 复用约定：缩略图列复用 @packages/blocks/ListColumns 的 createIconColumn（IconAvatar 固定方形图标），
 * 状态、时间与操作列复用同文件的 createStatusColumn / createTimeColumn / createActionsColumn，按钮与开关由 ListButtons 提供；
 * 卡片、列渲染、三态与分页复用 @packages/components/DataTable。
 * 关键约束：组件内不发起请求、不持有页面级状态；视图行把 thumbnail 映射为 image、字符串状态映射为数值型 status，
 * 发布与操作回调仍取回原始记录；预览请求中仅匹配 previewingId 的行显示加载态，其余行禁用防重入；
 * 发布时间经 createTimeColumn 展示相对时间与完整时间气泡，未发布不包裹气泡。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { PreviewButton } from '@packages/blocks/ListButtons'
import {
    createActionsColumn,
    createIconColumn,
    createStatusColumn,
    createTimeColumn,
} from '@packages/blocks/ListColumns'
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
    /** 请求中的内容 id：匹配行显示加载态，其余行禁用防重入 */
    previewingId: number | null
    onPreview: (item: AdminPostItem) => void
    onEdit: (item: AdminPostItem) => void
    onPublish: (item: AdminPostItem) => void
    onDelete: (item: AdminPostItem) => void
}

/** 视图行：状态列要求 status 为数值，IconAvatar 读取 image，source 保留原始记录供操作回调使用 */
interface ContentRow extends Omit<AdminPostItem, 'status'> {
    status: number
    image: string | null
    source: AdminPostItem
}

export function ContentTable({
    children,
    list,
    isLoading,
    page,
    totalPages,
    onPageChange,
    previewingId,
    onPreview,
    onEdit,
    onPublish,
    onDelete,
}: ContentTableProps): ReactElement {
    const { t } = useTranslation()
    const rows: ContentRow[] = list.map((item) => ({
        ...item,
        status: item.status === 'published' ? 1 : 0,
        image: item.thumbnail === '' ? null : item.thumbnail,
        source: item,
    }))
    const iconColumn = createIconColumn<ContentRow>(t('content.label.thumbnail'))
    const timeColumn = createTimeColumn<ContentRow>(t('content.label.publishedAt'), (row) => row.publishedAt)
    const statusColumn = createStatusColumn<ContentRow>((id) => {
        const row = rows.find((candidate) => candidate.id === id)
        if (row !== undefined) onPublish(row.source)
    })
    const actionsColumn = createActionsColumn<ContentRow>(
        (row) => onEdit(row.source),
        (row) => onDelete(row.source),
        (row) => (
            <PreviewButton
                onClick={() => onPreview(row.source)}
                disabled={previewingId !== null && previewingId !== row.source.id}
                isLoading={previewingId === row.source.id}
                label={t('common.preview')}
            />
        ),
    )
    const columns: Column<ContentRow>[] = [
        iconColumn,
        { key: 'title', header: t('content.label.title'), dataIndex: 'title' },
        {
            key: 'categories',
            header: t('content.label.categories'),
            render: (row) => (row.categories.length === 0 ? '—' : row.categories.join('、')),
        },
        timeColumn,
        statusColumn,
        { ...actionsColumn, sticky: 'end' },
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
