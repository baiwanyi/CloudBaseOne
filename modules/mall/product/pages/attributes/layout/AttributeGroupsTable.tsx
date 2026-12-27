/**
 * 属性分组表格：展示分组名称、属性数、排序与状态，支持筛选属性、编辑、启停与删除。
 * 复用约定：数据与回调由 AttributesPage 注入，删除经二次确认按钮触发。
 * 关键约束：无请求与业务状态；写操作进行中禁用行内按钮。
 */
'use client'

import { Button } from '@components/ui/button'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { DeleteConfirmButton } from '@packages/blocks/DeleteConfirmButton'
import type { ProductAttributeGroupItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { ReactElement } from 'react'

export interface AttributeGroupsTableProps {
    groups: ProductAttributeGroupItem[]
    selectedGroupId: number | null
    isLoading: boolean
    isMutating: boolean
    onSelectGroup: (groupId: number | null) => void
    onEdit: (item: ProductAttributeGroupItem) => void
    onToggleStatus: (item: ProductAttributeGroupItem) => void
    onDelete: (item: ProductAttributeGroupItem) => void
}

export const AttributeGroupsTable = ({
    groups,
    selectedGroupId,
    isLoading,
    isMutating,
    onSelectGroup,
    onEdit,
    onToggleStatus,
    onDelete,
}: AttributeGroupsTableProps): ReactElement => {
    if (isLoading) {
        return (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        )
    }
    if (groups.length === 0) {
        return <p className="py-6 text-center text-sm text-muted-foreground">暂无属性分组</p>
    }
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>分组名称</TableHead>
                    <TableHead className="w-24">属性数</TableHead>
                    <TableHead className="w-20">排序</TableHead>
                    <TableHead className="w-20">状态</TableHead>
                    <TableHead className="w-72">操作</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {groups.map((group) => {
                    const isSelected = selectedGroupId === group.id
                    return (
                        <TableRow key={group.id}>
                            <TableCell>
                                <div className="flex flex-col">
                                    <span>{group.name}</span>
                                    {group.remark !== null && group.remark.length > 0 && (
                                        <span className="text-xs text-muted-foreground">{group.remark}</span>
                                    )}
                                </div>
                            </TableCell>
                            <TableCell>{group.attributeCount}</TableCell>
                            <TableCell>{group.sort}</TableCell>
                            <TableCell>{group.status === 1 ? '启用' : '停用'}</TableCell>
                            <TableCell>
                                <div className="flex items-center gap-2">
                                    <Button
                                        variant={isSelected ? 'secondary' : 'outline'}
                                        size="sm"
                                        onClick={() => onSelectGroup(isSelected ? null : group.id)}
                                    >
                                        {isSelected ? '显示全部属性' : '查看属性'}
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={isMutating}
                                        onClick={() => onEdit(group)}
                                    >
                                        编辑
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={isMutating}
                                        onClick={() => onToggleStatus(group)}
                                    >
                                        {group.status === 1 ? '停用' : '启用'}
                                    </Button>
                                    <DeleteConfirmButton
                                        tooltip={`删除分组 ${group.name}`}
                                        title="删除分组"
                                        description={`确定删除属性分组「${group.name}」？分组下存在属性定义时无法删除。`}
                                        onConfirm={() => onDelete(group)}
                                        props={{ disabled: isMutating }}
                                    />
                                </div>
                            </TableCell>
                        </TableRow>
                    )
                })}
            </TableBody>
        </Table>
    )
}
