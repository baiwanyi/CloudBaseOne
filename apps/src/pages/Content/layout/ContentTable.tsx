/**
 * 内容列表表格：展示标题、标识、发布状态开关与编辑 / 删除入口。
 * 复用约定：状态列与操作列复用 @packages/blocks/ListColumns 的 createStatusColumn / createActionsColumn，
 * 底层按钮与开关由 ListButtons 提供；数据与回调由 ContentPage 经 props 注入，加载态复用 Skeleton 占位。
 * 关键约束：组件内不发起请求、不持有页面级状态；视图行把字符串状态映射为数值型 status 供状态列使用，
 * 发布与操作回调仍取回原始记录，避免视图字段污染业务数据。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { createActionsColumn, createStatusColumn } from '@packages/blocks/ListColumns'
import type { AdminPostItem } from '@packages/contracts'
import type { ReactElement } from 'react'

interface ContentTableProps {
    list: readonly AdminPostItem[]
    isLoading: boolean
    onEdit: (item: AdminPostItem) => void
    onPublish: (item: AdminPostItem) => void
    onDelete: (item: AdminPostItem) => void
}

/** 视图行：状态列要求 status 为数值，source 保留原始记录供操作回调使用 */
interface ContentRow extends Omit<AdminPostItem, 'status'> {
    status: number
    source: AdminPostItem
}

export function ContentTable({ list, isLoading, onEdit, onPublish, onDelete }: ContentTableProps): ReactElement {
    const { t } = useTranslation()
    if (isLoading) {
        return (
            <div className="space-y-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        )
    }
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

    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>{t('content.label.title')}</TableHead>
                    <TableHead>{t('content.label.slug')}</TableHead>
                    <TableHead>{t('common.status')}</TableHead>
                    <TableHead>{t('common.operation')}</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map((row) => (
                    <TableRow key={row.id}>
                        <TableCell>{row.title}</TableCell>
                        <TableCell className="font-mono text-sm">{row.slug}</TableCell>
                        <TableCell className={statusColumn.className}>{statusColumn.render(row)}</TableCell>
                        <TableCell className={actionsColumn.className}>{actionsColumn.render(row)}</TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    )
}
