/**
 * 分类列表表格：展示缩略图、名称、标识、内容数、创建时间与编辑 / 删除入口。
 * 复用约定：缩略图列复用 @packages/blocks/ListColumns 的 createIconColumn（IconAvatar 固定方形图标），
 * 时间列复用同文件的 createTimeColumn，操作列复用 createActionsColumn，底层按钮由 ListButtons 提供；
 * 数据与回调由 TermsPage 经 props 注入，卡片、列渲染与三态展示复用 @packages/components/DataTable。
 * 关键约束：组件内不发起请求、不持有页面级状态；视图行把 thumbnail 映射为 IconAvatar 的 image 字段，空串映射为 null 以回退占位图。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { createActionsColumn, createIconColumn, createTimeColumn } from '@packages/blocks/ListColumns'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { TermItem } from '@packages/contracts'
import type { ReactElement, ReactNode } from 'react'

interface TermsTableProps {
    children?: ReactNode
    items: readonly TermItem[]
    isLoading: boolean
    onEdit: (item: TermItem) => void
    onDelete: (item: TermItem) => void
}

/** 视图行：IconAvatar 读取 image 字段，映射 thumbnail 并保留原始记录供编辑 / 删除回调使用 */
interface TermRow extends TermItem {
    readonly image: string | null
}

export function TermsTable({ children, items, isLoading, onEdit, onDelete }: TermsTableProps): ReactElement {
    const { t } = useTranslation()
    const rows: TermRow[] = items.map((item) => ({
        ...item,
        image: item.thumbnail === '' ? null : item.thumbnail,
    }))
    const iconColumn = createIconColumn<TermRow>(t('terms.label.icon'))
    const timeColumn = createTimeColumn<TermRow>(t('terms.label.createdAt'), (item) => item.createdAt)
    const actionsColumn = createActionsColumn<TermRow>(
        (item) => onEdit(item),
        (item) => onDelete(item),
    )
    const columns: Column<TermRow>[] = [
        iconColumn,
        { key: 'name', header: t('terms.label.name'), dataIndex: 'name' },
        { key: 'slug', header: t('terms.label.slug'), dataIndex: 'slug', className: 'font-mono text-sm' },
        { key: 'count', header: t('terms.label.count'), dataIndex: 'count' },
        timeColumn,
        actionsColumn,
    ]

    return (
        <DataTable columns={columns} data={rows} isLoading={isLoading}>
            {children}
        </DataTable>
    )
}
