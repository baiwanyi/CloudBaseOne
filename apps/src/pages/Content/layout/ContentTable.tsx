/**
 * 内容列表表格：展示封面缩略图、标题、分类、发布时间、发布状态开关与预览 / 编辑 / 删除入口。
 * 复用约定：状态列与操作列复用 @packages/blocks/ListColumns 的 createStatusColumn / createActionsColumn，
 * 底层按钮与开关由 ListButtons 提供；卡片、列渲染、三态与分页复用 @packages/components/DataTable。
 * 关键约束：组件内不发起请求、不持有页面级状态；预览由调用方经 onPreview 注入，请求中以 previewingId
 * 匹配的行显示加载态，其余行禁用防重入；
 * 发布时间展示相对时间，悬停经统一 Tooltip 展示完整本地时间，未发布不包裹气泡；
 * 视图行把字符串状态映射为数值型 status 供状态列使用，发布与操作回调仍取回原始记录，避免视图字段污染业务数据。
 */
'use client'

import { IconPhoto } from '@tabler/icons-react'
import { useTranslation } from '@apps/hooks'
import { Tooltip, TooltipContent, TooltipTrigger } from '@components/ui/tooltip'
import { PreviewButton } from '@packages/blocks/ListButtons'
import { createActionsColumn, createStatusColumn } from '@packages/blocks/ListColumns'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { AdminPostItem } from '@packages/contracts'
import { formatFileTime, formatRelativeTime } from '@packages/shared-utils/format'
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

/** 视图行：状态列要求 status 为数值，source 保留原始记录供操作回调使用 */
interface ContentRow extends Omit<AdminPostItem, 'status'> {
    status: number
    source: AdminPostItem
}

/** 发布时间展示：未发布显示占位符，已发布转为相对时间 */
function formatPublishedAt(value: string | null): string {
    if (value === null || value === '') return '—'
    return formatRelativeTime(value)
}

/** 发布时间悬停提示：展示完整本地时间，未发布或空值不展示气泡 */
function formatPublishedAtTooltip(value: string | null): string | undefined {
    if (value === null || value === '') return undefined
    return formatFileTime(value)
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
        source: item,
    }))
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
        {
            key: 'categories',
            header: t('content.label.categories'),
            render: (row) => (row.categories.length === 0 ? '—' : row.categories.join('、')),
        },
        {
            key: 'publishedAt',
            header: t('content.label.publishedAt'),
            render: (row) => {
                const text = formatPublishedAt(row.publishedAt)
                const tooltip = formatPublishedAtTooltip(row.publishedAt)
                if (tooltip === undefined) return text
                const label = <span>{text}</span>
                return (
                    <Tooltip>
                        <TooltipTrigger render={label} />
                        <TooltipContent>{tooltip}</TooltipContent>
                    </Tooltip>
                )
            },
        },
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
