/**
 * 库存表格：展示库存数量、成本、预警阈值与低库存状态，承载筛选与预估可售操作。
 * 复用约定：数据与回调由 StockPage 注入，预估值由服务端计算。
 * 关键约束：无请求与业务状态；加载骨架与空态齐备，金额以整数分展示。
 */
'use client'

import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { StockItem } from '../../../../../../cloudfunctions/inventory/inventory.contracts'
import type { ReactElement } from 'react'

export interface StockTableProps {
    rows: StockItem[]
    isLoading: boolean
    keyword: string
    isLowStockOnly: boolean
    onKeywordChange: (keyword: string) => void
    onLowStockChange: (lowStock: boolean) => void
    onEstimate: (productSkuId: number) => void
}

export const StockTable = ({
    rows,
    isLoading,
    keyword,
    isLowStockOnly,
    onKeywordChange,
    onLowStockChange,
    onEstimate,
}: StockTableProps): ReactElement => (
    <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
            <Input
                className="max-w-56"
                placeholder="搜索 SKU 编码、规格或商品..."
                value={keyword}
                onChange={(event) => onKeywordChange(event.target.value)}
            />
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                    type="checkbox"
                    checked={isLowStockOnly}
                    onChange={(event) => onLowStockChange(event.target.checked)}
                />
                仅看低库存
            </label>
        </div>
        {isLoading ? (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">暂无库存记录，请先入库</p>
        ) : (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>SKU</TableHead>
                        <TableHead>商品</TableHead>
                        <TableHead>类型</TableHead>
                        <TableHead>库存</TableHead>
                        <TableHead>单位成本（分）</TableHead>
                        <TableHead>预警阈值</TableHead>
                        <TableHead>状态</TableHead>
                        <TableHead>操作</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((row) => (
                        <TableRow key={row.skuId}>
                            <TableCell className="font-mono text-xs">
                                #{row.skuId} {row.skuCode ?? ''}
                            </TableCell>
                            <TableCell>
                                {row.spuTitle} / {row.skuName || '-'}
                            </TableCell>
                            <TableCell>{row.itemType === 'MATERIAL' ? '物料' : '成品'}</TableCell>
                            <TableCell>
                                {row.stockQty} {row.unit}
                            </TableCell>
                            <TableCell>{row.unitCostCents}</TableCell>
                            <TableCell>{row.stockWarningQty}</TableCell>
                            <TableCell>
                                <Badge variant={row.isLowStock ? 'destructive' : 'secondary'}>
                                    {row.isLowStock ? '低库存' : '正常'}
                                </Badge>
                            </TableCell>
                            <TableCell>
                                {row.itemType === 'PRODUCT' && (
                                    <Button variant="outline" size="sm" onClick={() => onEstimate(row.skuId)}>
                                        预估可售
                                    </Button>
                                )}
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )}
    </div>
)
