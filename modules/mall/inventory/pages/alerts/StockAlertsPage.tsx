/**
 * 补货提醒页：按状态分页查看低库存预警与建议补货量。
 * 复用约定：数据与分页回调由 useStockAlerts 提供，状态标签取自 inventory.contracts。
 * 关键约束：页面只读；入库或盘点恢复库存后服务端自动置 RESOLVED。
 */
'use client'

import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { useStockAlerts } from './hook/useStockAlerts'
import type { ReactElement } from 'react'
import { STOCK_ALERT_STATUS_LABELS } from '../../../../../cloudfunctions/inventory/inventory.contracts'

export default function StockAlertsPage(): ReactElement {
    const { items, isLoading, error, page, setPage, totalPages, statusFilter, setStatusFilter } = useStockAlerts()
    const handleStatusChange = (next: string | null): void => {
        if (next === null) return
        if (next === 'OPEN') setStatusFilter('OPEN')
        else if (next === 'RESOLVED') setStatusFilter('RESOLVED')
        else setStatusFilter(undefined)
    }
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>补货提醒</AppTitle>
                <AppDescription>查看低库存预警、建议补货量与处理状态</AppDescription>
            </AppHeader>
            {error !== null && <AppMessage title={error} variant="destructive" />}
            <AppContent>
                <div className="flex flex-wrap items-center gap-2">
                    <Select value={statusFilter ?? 'all'} onValueChange={handleStatusChange}>
                        <SelectTrigger className="w-32">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">全部状态</SelectItem>
                            <SelectItem value="OPEN">{STOCK_ALERT_STATUS_LABELS.OPEN}</SelectItem>
                            <SelectItem value="RESOLVED">{STOCK_ALERT_STATUS_LABELS.RESOLVED}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                {isLoading ? (
                    <Skeleton className="h-24 w-full" />
                ) : items.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">暂无补货提醒</p>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>SKU</TableHead>
                                <TableHead>类型</TableHead>
                                <TableHead>当前库存</TableHead>
                                <TableHead>预警阈值</TableHead>
                                <TableHead>建议补货</TableHead>
                                <TableHead>状态</TableHead>
                                <TableHead>创建时间</TableHead>
                                <TableHead>解决时间</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell>#{item.skuId}</TableCell>
                                    <TableCell>{item.alertType === 'OUT_OF_STOCK' ? '缺货' : '低库存'}</TableCell>
                                    <TableCell>{item.currentQty}</TableCell>
                                    <TableCell>{item.warningQty}</TableCell>
                                    <TableCell>{item.suggestQty}</TableCell>
                                    <TableCell>
                                        <Badge variant={item.status === 'OPEN' ? 'destructive' : 'secondary'}>
                                            {STOCK_ALERT_STATUS_LABELS[item.status]}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="whitespace-nowrap text-xs">{item.createdAt}</TableCell>
                                    <TableCell className="whitespace-nowrap text-xs">{item.resolvedAt ?? '-'}</TableCell>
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
