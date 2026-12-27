/**
 * 品牌列表表格：展示品牌名称、描述、排序与状态，承载搜索与行内操作。
 * 复用约定：数据与回调由 BrandsPage 注入，删除经 @packages/blocks 的二次确认按钮触发。
 * 关键约束：无请求与业务状态；写操作进行中禁用行内按钮，首行渲染搜索输入框。
 */
'use client'

import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { DeleteConfirmButton } from '@packages/blocks/DeleteConfirmButton'
import type { ProductBrandItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { ReactElement } from 'react'

export interface BrandsTableProps {
    rows: ProductBrandItem[]
    isLoading: boolean
    isMutating: boolean
    keyword: string
    onKeywordChange: (keyword: string) => void
    onEdit: (item: ProductBrandItem) => void
    onToggleStatus: (item: ProductBrandItem) => void
    onDelete: (item: ProductBrandItem) => void
}

export const BrandsTable = ({
    rows,
    isLoading,
    isMutating,
    keyword,
    onKeywordChange,
    onEdit,
    onToggleStatus,
    onDelete,
}: BrandsTableProps): ReactElement => (
    <div className="flex flex-col gap-4">
        <Input
            className="max-w-xs"
            placeholder="搜索品牌名称..."
            value={keyword}
            onChange={(event) => onKeywordChange(event.target.value)}
        />
        {isLoading ? (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">暂无品牌</p>
        ) : (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>品牌名称</TableHead>
                        <TableHead>简介</TableHead>
                        <TableHead className="w-20">排序</TableHead>
                        <TableHead className="w-24">状态</TableHead>
                        <TableHead className="w-56">操作</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((item) => (
                        <TableRow key={item.id}>
                            <TableCell>{item.name}</TableCell>
                            <TableCell className="max-w-64 truncate text-muted-foreground">
                                {item.description ?? '-'}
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
                                        tooltip={`删除品牌 ${item.name}`}
                                        title="删除品牌"
                                        description={`确定删除品牌「${item.name}」？删除后不可恢复。`}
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
