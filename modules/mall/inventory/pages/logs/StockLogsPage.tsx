/**
 * 库存流水页：按变动类型分页查看库存流水与关联单号。
 * 复用约定：数据与分页回调由 useStockLogs 提供，类型标签取自 inventory.contracts。
 * 关键约束：页面只读；查询错误经 AppMessage 展示，类型筛选变化重置页码。
 */
'use client'

import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { useStockLogs } from './hook/useStockLogs'
import type { ReactElement } from 'react'
import { STOCK_LOG_TYPE_LABELS, type StockLogType } from '../../../../../cloudfunctions/inventory/inventory.contracts'

const TYPE_ENTRIES = Object.entries(STOCK_LOG_TYPE_LABELS) as Array<[StockLogType, string]>

export default function StockLogsPage(): ReactElement {
    const { items, isLoading, error, page, setPage, totalPages, typeFilter, setTypeFilter } = useStockLogs()
    const handleTypeChange = (next: string | null): void => {
        if (next === null) return
        if (next === 'all') {
            setTypeFilter(undefined)
            return
        }
        const matched = TYPE_ENTRIES.find(([type]) => type === next)
        setTypeFilter(matched?.[0])
    }
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>库存流水</AppTitle>
                <AppDescription>查看入库、销售扣减、回补与盘点差异流水</AppDescription>
            </AppHeader>
            {error !== null && <AppMessage title={error} variant="destructive" />}
            <AppContent>
                <div className="flex flex-wrap items-center gap-2">
                    <Select value={typeFilter === undefined ? 'all' : typeFilter} onValueChange={handleTypeChange}>
                        <SelectTrigger className="w-36">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">全部类型</SelectItem>
                            {TYPE_ENTRIES.map(([type, label]) => (
                                <SelectItem key={type} value={type}>
                                    {label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                {isLoading ? (
                    <Skeleton className="h-24 w-full" />
                ) : items.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">暂无库存流水</p>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>时间</TableHead>
                                <TableHead>类型</TableHead>
                                <TableHead>SKU</TableHead>
                                <TableHead>变动前</TableHead>
                                <TableHead>变动</TableHead>
                                <TableHead>变动后</TableHead>
                                <TableHead>关联单号</TableHead>
                                <TableHead>备注</TableHead>
                                <TableHead>操作人</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell className="whitespace-nowrap text-xs">{item.createdAt}</TableCell>
                                    <TableCell>{STOCK_LOG_TYPE_LABELS[item.type]}</TableCell>
                                    <TableCell>#{item.skuId}</TableCell>
                                    <TableCell>{item.beforeQty}</TableCell>
                                    <TableCell>{item.changeQty}</TableCell>
                                    <TableCell>{item.afterQty}</TableCell>
                                    <TableCell className="font-mono text-xs">{item.refId ?? '-'}</TableCell>
                                    <TableCell className="text-xs">{item.remark ?? '-'}</TableCell>
                                    <TableCell className="text-xs">{item.operator ?? '-'}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
                <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={setPage} />
            </AppContent>
        </AppPage>
    )
}
