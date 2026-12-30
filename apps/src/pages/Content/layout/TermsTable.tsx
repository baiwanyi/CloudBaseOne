/**
 * 分类列表表格：展示名称、标识、内容数与编辑 / 删除入口。
 * 复用约定：操作列复用 @packages/blocks/ListColumns 的 createActionsColumn，底层按钮由 ListButtons 提供；
 * 数据与回调由 TermsPage 经 props 注入，卡片、列渲染与三态展示复用 @packages/components/DataTable。
 * 关键约束：组件内不发起请求、不持有页面级状态。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { createActionsColumn } from '@packages/blocks/ListColumns'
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

export function TermsTable({ children, items, isLoading, onEdit, onDelete }: TermsTableProps): ReactElement {
    const { t } = useTranslation()
    const actionsColumn = createActionsColumn<TermItem>(
        (item) => onEdit(item),
        (item) => onDelete(item),
    )
    const columns: Column<TermItem>[] = [
        { key: 'name', header: t('terms.label.name'), dataIndex: 'name' },
        { key: 'slug', header: t('terms.label.slug'), dataIndex: 'slug', className: 'font-mono text-sm' },
        { key: 'count', header: t('terms.label.count'), dataIndex: 'count' },
        actionsColumn,
    ]

    return (
        <DataTable columns={columns} data={items} isLoading={isLoading}>
            {children}
        </DataTable>
    )
}
