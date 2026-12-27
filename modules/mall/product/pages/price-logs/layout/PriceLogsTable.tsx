/**
 * 价格日志表格：展示商品名称、调整前后价格、操作人与时间，承载商品筛选与分页。
 * 复用约定：数据与回调由 PriceLogsPage 注入，分页条复用 @packages/blocks 的 PaginationBar。
 * 关键约束：无请求与业务状态；差额为正数时高亮展示。
 */
'use client'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { formatCentsToYuan } from '@packages/fn/amount'
import type { ProductItem, ProductPriceLogItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { ReactElement } from 'react'

export interface PriceLogsTableProps {
    rows: ProductPriceLogItem[]
    products: ProductItem[]
    productId: number | null
    isLoading: boolean
    page: number
    totalPages: number
    onProductChange: (productId: number | null) => void
    onPageChange: (page: number) => void
}

export const PriceLogsTable = ({
    rows,
    products,
    productId,
    isLoading,
    page,
    totalPages,
    onProductChange,
    onPageChange,
}: PriceLogsTableProps): ReactElement => (
    <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
            <Select
                value={productId === null ? 'all' : String(productId)}
                onValueChange={(next) => {
                    if (next === null) return
                    onProductChange(next === 'all' ? null : Number(next))
                }}
            >
                <SelectTrigger className="w-72">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="all">全部商品</SelectItem>
                    {products.map((product) => (
                        <SelectItem key={product.id} value={String(product.id)}>
                            {product.title}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
        {isLoading ? (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">暂无价格变更记录</p>
        ) : (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>商品 ID</TableHead>
                        <TableHead>调整前</TableHead>
                        <TableHead>调整后</TableHead>
                        <TableHead>操作人</TableHead>
                        <TableHead>调整时间</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((row) => (
                        <TableRow key={row.id}>
                            <TableCell>{row.spuId}</TableCell>
                            <TableCell>¥{formatCentsToYuan(row.oldPriceCents)}</TableCell>
                            <TableCell>¥{formatCentsToYuan(row.newPriceCents)}</TableCell>
                            <TableCell>{row.operator ?? '-'}</TableCell>
                            <TableCell className="whitespace-nowrap text-xs">{row.createdAt}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )}
        <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={onPageChange} />
    </div>
)
