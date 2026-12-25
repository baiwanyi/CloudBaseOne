/**
 * 售后模板列表表格：展示标题、正文摘要、排序与状态，承载搜索与行内操作。
 * 复用约定：数据与回调由 AftersaleTemplatesPage 注入，删除经二次确认按钮触发。
 * 关键约束：无请求与业务状态；写操作进行中禁用行内按钮。
 */
'use client'

import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { DeleteConfirmButton } from '@packages/blocks/DeleteConfirmButton'
import type { ProductAftersaleTemplateItem } from '../../../product.contracts'
import type { ReactElement } from 'react'

export interface AftersaleTemplatesTableProps {
    rows: ProductAftersaleTemplateItem[]
    isLoading: boolean
    isMutating: boolean
    keyword: string
    onKeywordChange: (keyword: string) => void
    onEdit: (item: ProductAftersaleTemplateItem) => void
    onToggleStatus: (item: ProductAftersaleTemplateItem) => void
    onDelete: (item: ProductAftersaleTemplateItem) => void
}

export const AftersaleTemplatesTable = ({
    rows,
    isLoading,
    isMutating,
    keyword,
    onKeywordChange,
    onEdit,
    onToggleStatus,
    onDelete,
}: AftersaleTemplatesTableProps): ReactElement => (
    <div className="flex flex-col gap-4">
        <Input
            className="max-w-xs"
            placeholder="搜索售后模板标题..."
            value={keyword}
            onChange={(event) => onKeywordChange(event.target.value)}
        />
        {isLoading ? (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">暂无售后模板</p>
        ) : (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>模板标题</TableHead>
                        <TableHead>正文预览</TableHead>
                        <TableHead className="w-20">排序</TableHead>
                        <TableHead className="w-20">状态</TableHead>
                        <TableHead className="w-56">操作</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((item) => (
                        <TableRow key={item.id}>
                            <TableCell>{item.title}</TableCell>
                            <TableCell className="max-w-96 truncate text-muted-foreground">
                                {item.content.replace(/[#*`>\n]/gu, ' ').slice(0, 120)}
                            </TableCell>
                            <TableCell>{item.sort}</TableCell>
                            <TableCell>{item.status === 1 ? '启用' : '停用'}</TableCell>
                            <TableCell>
                                <div className="flex items-center gap-2">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={isMutating}
                                        onClick={() => onEdit(item)}
                                    >
                                        编辑
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={isMutating}
                                        onClick={() => onToggleStatus(item)}
                                    >
                                        {item.status === 1 ? '停用' : '启用'}
                                    </Button>
                                    <DeleteConfirmButton
                                        tooltip={`删除售后模板 ${item.title}`}
                                        title="删除售后模板"
                                        description={`确定删除售后模板「${item.title}」？已关联商品将自动解除关联。`}
                                        onConfirm={() => onDelete(item)}
                                        props={{ disabled: isMutating }}
                                    />
                                </div>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )}
    </div>
)
