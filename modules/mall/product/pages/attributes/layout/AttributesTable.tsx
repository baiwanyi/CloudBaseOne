/**
 * 属性定义表格：展示名称、分组、输入类型、必填、预设值与状态，承载编辑、预设值与删除操作。
 * 复用约定：数据与回调由 AttributesPage 注入，删除经二次确认按钮触发。
 * 关键约束：无请求与业务状态；预设值仅做文本预览，完整管理在预设值弹窗中完成。
 */
'use client'

import { Button } from '@components/ui/button'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { DeleteConfirmButton } from '@packages/blocks/DeleteConfirmButton'
import type { ProductAttributeGroupItem, ProductAttributeItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { ReactElement } from 'react'
import { INPUT_TYPE_LABELS } from '../../../utils'

export interface AttributesTableProps {
    rows: ProductAttributeItem[]
    groups: ProductAttributeGroupItem[]
    isLoading: boolean
    isMutating: boolean
    onEdit: (item: ProductAttributeItem) => void
    onToggleStatus: (item: ProductAttributeItem) => void
    onOpenValues: (item: ProductAttributeItem) => void
    onDelete: (item: ProductAttributeItem) => void
}

export const AttributesTable = ({
    rows,
    groups,
    isLoading,
    isMutating,
    onEdit,
    onToggleStatus,
    onOpenValues,
    onDelete,
}: AttributesTableProps): ReactElement => {
    if (isLoading) {
        return (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        )
    }
    if (rows.length === 0) {
        return <p className="py-6 text-center text-sm text-muted-foreground">暂无属性定义</p>
    }
    const groupNameById = new Map(groups.map((group) => [group.id, group.name]))
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>属性名称</TableHead>
                    <TableHead className="w-40">所属分组</TableHead>
                    <TableHead className="w-28">输入类型</TableHead>
                    <TableHead className="w-20">必填</TableHead>
                    <TableHead className="w-48">预设值</TableHead>
                    <TableHead className="w-16">排序</TableHead>
                    <TableHead className="w-20">状态</TableHead>
                    <TableHead className="w-72">操作</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map((item) => (
                    <TableRow key={item.id}>
                        <TableCell>{item.name}</TableCell>
                        <TableCell>{groupNameById.get(item.groupId) ?? '-'}</TableCell>
                        <TableCell>{INPUT_TYPE_LABELS[item.inputType]}</TableCell>
                        <TableCell>{item.isRequired ? '是' : '否'}</TableCell>
                        <TableCell className="max-w-48 truncate text-muted-foreground">
                            {item.presetValues.length === 0
                                ? '-'
                                : item.presetValues.map((value) => value.value).join('、')}
                        </TableCell>
                        <TableCell>{item.sort}</TableCell>
                        <TableCell>{item.status === 1 ? '启用' : '停用'}</TableCell>
                        <TableCell>
                            <div className="flex items-center gap-2">
                                <Button variant="outline" size="sm" disabled={isMutating} onClick={() => onEdit(item)}>
                                    编辑
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={isMutating}
                                    onClick={() => onOpenValues(item)}
                                >
                                    预设值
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
                                    tooltip={`删除属性 ${item.name}`}
                                    title="删除属性定义"
                                    description={`确定删除属性「${item.name}」？已被商品使用时无法删除。`}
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
