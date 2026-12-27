/**
 * 分类树表格：按层级缩进展示分类、排序与状态，承载编辑、启停、属性绑定与删除操作。
 * 复用约定：行数据与操作回调由 CategoriesPage 注入，删除经二次确认按钮触发。
 * 关键约束：无请求与业务状态；写操作进行中禁用行内按钮。
 */
'use client'

import { Button } from '@components/ui/button'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { DeleteConfirmButton } from '@packages/blocks/DeleteConfirmButton'
import type { ProductCategoryItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { FlatCategoryRow } from '../../../utils'
import type { ReactElement } from 'react'

export interface CategoriesTableProps {
    rows: FlatCategoryRow[]
    isLoading: boolean
    isMutating: boolean
    onEdit: (item: ProductCategoryItem) => void
    onToggleStatus: (item: ProductCategoryItem) => void
    onOpenBindings: (item: ProductCategoryItem) => void
    onDelete: (item: ProductCategoryItem) => void
}

export const CategoriesTable = ({
    rows,
    isLoading,
    isMutating,
    onEdit,
    onToggleStatus,
    onOpenBindings,
    onDelete,
}: CategoriesTableProps): ReactElement => {
    if (isLoading) {
        return (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        )
    }
    if (rows.length === 0) {
        return <p className="py-8 text-center text-sm text-muted-foreground">暂无分类</p>
    }
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>分类名称</TableHead>
                    <TableHead className="w-20">排序</TableHead>
                    <TableHead className="w-24">状态</TableHead>
                    <TableHead className="w-64">操作</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map((row) => (
                    <TableRow key={row.item.id}>
                        <TableCell>
                            <span className="text-muted-foreground">{'　'.repeat(row.depth)}</span>
                            {row.item.name}
                        </TableCell>
                        <TableCell>{row.item.sort}</TableCell>
                        <TableCell>{row.item.status === 1 ? '启用' : '停用'}</TableCell>
                        <TableCell>
                            <div className="flex items-center gap-2">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={isMutating}
                                    onClick={() => onEdit(row.item)}
                                >
                                    编辑
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={isMutating}
                                    onClick={() => onToggleStatus(row.item)}
                                >
                                    {row.item.status === 1 ? '停用' : '启用'}
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={isMutating}
                                    onClick={() => onOpenBindings(row.item)}
                                >
                                    属性绑定
                                </Button>
                                <DeleteConfirmButton
                                    tooltip={`删除分类 ${row.item.name}`}
                                    title="删除分类"
                                    description={`确定删除分类「${row.item.name}」？存在子分类或关联商品时无法删除。`}
                                    onConfirm={() => onDelete(row.item)}
                                    props={{ disabled: isMutating }}
                                />
                            </div>
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    )
}
