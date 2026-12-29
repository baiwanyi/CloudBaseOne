/**
 * 分类列表表格：展示名称、标识、内容数与编辑 / 删除入口。
 * 复用约定：操作列复用 @packages/blocks/ListColumns 的 createActionsColumn，底层按钮由 ListButtons 提供；
 * 数据与回调由 TermsPage 经 props 注入，加载态复用 Skeleton 占位。
 * 关键约束：组件内不发起请求、不持有页面级状态。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { createActionsColumn } from '@packages/blocks/ListColumns'
import type { TermItem } from '@packages/contracts'
import type { ReactElement } from 'react'

interface TermsTableProps {
    items: readonly TermItem[]
    isLoading: boolean
    onEdit: (item: TermItem) => void
    onDelete: (item: TermItem) => void
}

export function TermsTable({ items, isLoading, onEdit, onDelete }: TermsTableProps): ReactElement {
    const { t } = useTranslation()
    if (isLoading) {
        return (
            <div className="space-y-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        )
    }
    const actionsColumn = createActionsColumn<TermItem>(
        (item) => onEdit(item),
        (item) => onDelete(item),
    )

    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>{t('terms.label.name')}</TableHead>
                    <TableHead>{t('terms.label.slug')}</TableHead>
                    <TableHead>{t('terms.label.count')}</TableHead>
                    <TableHead>{t('common.operation')}</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {items.map((item) => (
                    <TableRow key={item.id}>
                        <TableCell>{item.name}</TableCell>
                        <TableCell className="font-mono text-sm">{item.slug}</TableCell>
                        <TableCell>{item.count}</TableCell>
                        <TableCell className={actionsColumn.className}>{actionsColumn.render(item)}</TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    )
}
