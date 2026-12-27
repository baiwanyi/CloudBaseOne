/**
 * SKU 模板列表表格：展示模板名称、规格组预览与排序，承载编辑与删除操作。
 * 复用约定：数据与回调由 SkuTemplatesPage 注入，删除经二次确认按钮触发。
 * 关键约束：无请求与业务状态；写操作进行中禁用行内按钮。
 */
'use client'

import { Button } from '@components/ui/button'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { DeleteConfirmButton } from '@packages/blocks/DeleteConfirmButton'
import type { ProductSkuTemplateItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { ReactElement } from 'react'

export interface SkuTemplatesTableProps {
    rows: ProductSkuTemplateItem[]
    isLoading: boolean
    isMutating: boolean
    onEdit: (item: ProductSkuTemplateItem) => void
    onDelete: (item: ProductSkuTemplateItem) => void
}

export const SkuTemplatesTable = ({
    rows,
    isLoading,
    isMutating,
    onEdit,
    onDelete,
}: SkuTemplatesTableProps): ReactElement => {
    if (isLoading) {
        return (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        )
    }
    if (rows.length === 0) {
        return <p className="py-8 text-center text-sm text-muted-foreground">暂无 SKU 规格模板</p>
    }
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>模板名称</TableHead>
                    <TableHead>规格组</TableHead>
                    <TableHead className="w-20">排序</TableHead>
                    <TableHead className="w-40">操作</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map((item) => (
                    <TableRow key={item.id}>
                        <TableCell>{item.name}</TableCell>
                        <TableCell className="max-w-96 truncate text-muted-foreground">
                            {item.specs.map((group) => `${group.name}: ${group.values.join('/')}`).join('；')}
                        </TableCell>
                        <TableCell>{item.sort}</TableCell>
                        <TableCell>
                            <div className="flex items-center gap-2">
                                <Button variant="outline" size="sm" disabled={isMutating} onClick={() => onEdit(item)}>
                                    编辑
                                </Button>
                                <DeleteConfirmButton
                                    tooltip={`删除模板 ${item.name}`}
                                    title="删除规格模板"
                                    description={`确定删除规格模板「${item.name}」？已套用的商品 SKU 不受影响。`}
                                    onConfirm={() => onDelete(item)}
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
