/**
 * 内容列表表格：展示标题、标识、状态与编辑/发布/删除入口。
 * 复用约定：数据与回调由 ContentPage 经 props 注入，加载态复用 Skeleton 占位。
 * 关键约束：组件内不发起请求、不持有页面级状态。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Button } from '@components/ui/button'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { AdminPostItem } from '@packages/contracts'
import type { ReactElement } from 'react'

interface ContentTableProps {
    list: readonly AdminPostItem[]
    isLoading: boolean
    onEdit: (item: AdminPostItem) => void
    onPublish: (item: AdminPostItem) => void
    onDelete: (item: AdminPostItem) => void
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
                {list.map((item) => (
                    <TableRow key={item.id}>
                        <TableCell>{item.title}</TableCell>
                        <TableCell className="font-mono text-sm">{item.slug}</TableCell>
                        <TableCell>{item.status === 'published' ? t('content.status.published') : t('content.status.draft')}</TableCell>
                        <TableCell>
                            <div className="flex gap-2">
                                <Button variant="outline" size="sm" onClick={() => onEdit(item)}>{t('common.edit')}</Button>
                                <Button variant="outline" size="sm" onClick={() => onPublish(item)}>
                                    {item.status === 'published' ? t('content.action.unpublish') : t('content.action.publish')}
                                </Button>
                                <Button variant="destructive" size="sm" onClick={() => onDelete(item)}>{t('common.delete')}</Button>
                            </div>
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    )
}
