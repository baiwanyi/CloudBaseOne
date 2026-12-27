/**
 * 场景商品表格：展示场景定价、推荐位、独立库存与已售数量，承载筛选与增删操作。
 * 复用约定：数据与回调由 DistributionPage 注入，删除经二次确认按钮触发。
 * 关键约束：无请求与业务状态；写操作进行中禁用行内按钮。
 */
'use client'

import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { DeleteConfirmButton } from '@packages/blocks/DeleteConfirmButton'
import { formatCentsToYuan } from '@packages/fn/amount'
import type { SceneProductItem } from '../../../../../../cloudfunctions/scene/scene.contracts'
import type { ReactElement } from 'react'

export interface SceneProductsTableProps {
    rows: SceneProductItem[]
    isLoading: boolean
    isMutating: boolean
    sceneId: number | null
    onSceneIdChange: (sceneId: number | null) => void
    onEdit: (item: SceneProductItem) => void
    onDelete: (item: SceneProductItem) => void
}

export const SceneProductsTable = ({
    rows,
    isLoading,
    isMutating,
    sceneId,
    onSceneIdChange,
    onEdit,
    onDelete,
}: SceneProductsTableProps): ReactElement => (
    <div className="flex flex-col gap-3">
        <Input
            className="max-w-48"
            type="number"
            min={1}
            placeholder="按场景 ID 筛选"
            value={sceneId === null ? '' : String(sceneId)}
            onChange={(event) => {
                const value = Number(event.target.value)
                onSceneIdChange(Number.isInteger(value) && value > 0 ? value : null)
            }}
        />
        {isLoading ? (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        ) : rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">暂无场景商品定价</p>
        ) : (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-24">场景 ID</TableHead>
                        <TableHead>商品</TableHead>
                        <TableHead className="w-24">场景价</TableHead>
                        <TableHead className="w-24">推荐</TableHead>
                        <TableHead className="w-20">库存</TableHead>
                        <TableHead className="w-20">已售</TableHead>
                        <TableHead className="w-40">操作</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((item) => (
                        <TableRow key={item.id}>
                            <TableCell>{item.sceneId}</TableCell>
                            <TableCell>{item.spuTitle}</TableCell>
                            <TableCell>¥{formatCentsToYuan(item.priceCents)}</TableCell>
                            <TableCell>
                                {item.isRecommend ? <Badge variant="secondary">推荐 {item.recommendSort}</Badge> : '-'}
                            </TableCell>
                            <TableCell>{item.stock}</TableCell>
                            <TableCell>{item.soldCount}</TableCell>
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
                                    <DeleteConfirmButton
                                        tooltip={`删除场景商品 ${item.spuTitle}`}
                                        title="删除场景商品"
                                        description={`确定从场景 ${item.sceneId} 移除商品「${item.spuTitle}」？`}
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
