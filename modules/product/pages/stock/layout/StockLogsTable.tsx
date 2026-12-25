/**
 * 库存流水表格：展示流水的类型、变更前后库存、关联单号、备注与操作人，并承载分页。
 * 复用约定：流水与分页回调由 StockPage 注入，分页条复用 @packages/blocks 的 PaginationBar。
 * 关键约束：无请求与业务状态；类型标签与徽标变体取自 Stock.types 常量。
 */
'use client'

import { Badge } from '@components/ui/badge'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import type { ProductStockLogItem } from '../../../product.contracts'
import type { ReactElement } from 'react'
import { STOCK_TYPE_LABELS, STOCK_TYPE_VARIANTS } from '../Stock.types'

export interface StockLogsTableProps {
    rows: ProductStockLogItem[]
    isLoading: boolean
    page: number
    totalPages: number
    onPageChange: (page: number) => void
}

export const StockLogsTable = ({
    rows,
    isLoading,
    page,
    totalPages,
    onPageChange,
}: StockLogsTableProps): ReactElement => {
    if (isLoading) {
        return (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        )
    }
    return (
        <div className="flex flex-col gap-3">
            {rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">暂无库存流水</p>
            ) : (
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>时间</TableHead>
                            <TableHead>类型</TableHead>
                            <TableHead>SKU 编码</TableHead>
                            <TableHead>变更前</TableHead>
                            <TableHead>变更后</TableHead>
                            <TableHead>变更量</TableHead>
                            <TableHead>关联单号</TableHead>
                            <TableHead>备注</TableHead>
                            <TableHead>操作人</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {rows.map((row) => (
                            <TableRow key={row.id}>
                                <TableCell className="whitespace-nowrap text-xs">{row.createdAt}</TableCell>
                                <TableCell>
                                    <Badge variant={STOCK_TYPE_VARIANTS[row.type] ?? 'outline'}>
                                        {STOCK_TYPE_LABELS[row.type] ?? String(row.type)}
                                    </Badge>
                                </TableCell>
                                <TableCell className="font-mono text-xs">{row.skuCode ?? '-'}</TableCell>
                                <TableCell>{row.before}</TableCell>
                                <TableCell>{row.after}</TableCell>
                                <TableCell>{row.change > 0 ? `+${row.change}` : row.change}</TableCell>
                                <TableCell className="max-w-40 truncate text-xs">{row.refId ?? '-'}</TableCell>
                                <TableCell className="max-w-48 truncate text-muted-foreground">
                                    {row.remark ?? '-'}
                                </TableCell>
                                <TableCell>{row.operator ?? '-'}</TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
            <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={onPageChange} />
        </div>
    )
}
