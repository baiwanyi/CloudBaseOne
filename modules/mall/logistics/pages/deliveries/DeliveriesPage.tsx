/**
 * 运单管理页：按状态/关键词查看运单，手动创建运单并按状态机推进运单状态。
 * 复用约定：数据与操作由 useLogisticsDeliveries 提供，状态与履约标签取自 logistics.contracts。
 * 关键约束：状态按钮由客户端按与服务端一致的允许迁移生成，最终以服务端校验为准。
 */
'use client'

import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { useLogisticsDeliveries } from './hook/useLogisticsDeliveries'
import type { ReactElement } from 'react'
import {
    DELIVERY_STATUS_LABELS,
    LOGISTICS_PROVIDER_LABELS,
    type DeliveryItem,
    type DeliveryStatus,
} from '../../../../../cloudfunctions/logistics/logistics.contracts'

const STATUS_ENTRIES = Object.entries(DELIVERY_STATUS_LABELS) as Array<[DeliveryStatus, string]>

function nextStatuses(item: DeliveryItem): DeliveryStatus[] {
    if (item.provider === 'WECHAT_EXPRESS') {
        if (item.status === 'CREATED') return ['PRINTED', 'CANCELLED']
        if (item.status === 'PRINTED') return ['PICKED', 'CANCELLED']
        if (item.status === 'PICKED') return ['IN_TRANSIT', 'CANCELLED']
        if (item.status === 'IN_TRANSIT') return ['DELIVERED']
        return []
    }
    if (item.status === 'PRE_ORDER') return ['WAITING_ACCEPT', 'CANCELLED']
    if (item.status === 'WAITING_ACCEPT') return ['ACCEPTED', 'CANCELLED', 'EXCEPTION']
    if (item.status === 'ACCEPTED') return ['PICKED', 'CANCELLED', 'EXCEPTION']
    if (item.status === 'PICKED') return ['DELIVERING', 'EXCEPTION']
    if (item.status === 'DELIVERING') return ['FINISHED', 'EXCEPTION']
    if (item.status === 'EXCEPTION') return ['RETURN_CONFIRMED', 'REORDERED']
    return []
}

export default function DeliveriesPage(): ReactElement {
    const {
        items,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
        statusFilter,
        setStatusFilter,
        keyword,
        setKeyword,
        form,
        updateForm,
        handleCreate,
        handleTransition,
        isSaving,
        actionError,
        clearActionError,
    } = useLogisticsDeliveries()
    const pageMessage = error ?? actionError
    const handleStatusChange = (next: string | null): void => {
        if (next === null) return
        if (next === 'all') {
            setStatusFilter(undefined)
            return
        }
        const matched = STATUS_ENTRIES.find(([status]) => status === next)
        setStatusFilter(matched?.[0])
    }
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>运单管理</AppTitle>
                <AppDescription>查看快递与即时配送运单，手动创建运单并按状态机推进</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <Card>
                    <CardHeader>
                        <CardTitle>创建运单</CardTitle>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                        <div className="grid gap-2 md:grid-cols-3">
                            <Input
                                placeholder="订单 ID"
                                value={form.orderId}
                                onChange={(event) => updateForm({ orderId: event.target.value })}
                            />
                            <Select
                                value={form.provider}
                                onValueChange={(next) => {
                                    if (next === 'WECHAT_EXPRESS' || next === 'WECHAT_FLASH') {
                                        updateForm({ provider: next })
                                    }
                                }}
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="WECHAT_EXPRESS">微信物流助手</SelectItem>
                                    <SelectItem value="WECHAT_FLASH">微信即时配送</SelectItem>
                                </SelectContent>
                            </Select>
                            <Input
                                placeholder="快递运单号 / 配送单号"
                                value={form.provider === 'WECHAT_EXPRESS' ? form.waybillNo : form.flashOrderNo}
                                onChange={(event) =>
                                    updateForm(
                                        form.provider === 'WECHAT_EXPRESS'
                                            ? { waybillNo: event.target.value }
                                            : { flashOrderNo: event.target.value },
                                    )
                                }
                            />
                        </div>
                        <div className="flex items-center gap-3">
                            <Button
                                disabled={isSaving}
                                onClick={() => {
                                    clearActionError()
                                    handleCreate()
                                }}
                            >
                                创建运单
                            </Button>
                        </div>
                    </CardContent>
                </Card>
                <div className="flex flex-wrap items-center gap-2">
                    <Input
                        className="max-w-56"
                        placeholder="搜索运单号/配送单号..."
                        value={keyword}
                        onChange={(event) => setKeyword(event.target.value)}
                    />
                    <Select value={statusFilter ?? 'all'} onValueChange={handleStatusChange}>
                        <SelectTrigger className="w-36">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">全部状态</SelectItem>
                            {STATUS_ENTRIES.map(([status, label]) => (
                                <SelectItem key={status} value={status}>
                                    {label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                {isLoading ? (
                    <Skeleton className="h-24 w-full" />
                ) : items.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">暂无运单</p>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>ID</TableHead>
                                <TableHead>订单</TableHead>
                                <TableHead>服务商</TableHead>
                                <TableHead>单号</TableHead>
                                <TableHead>状态</TableHead>
                                <TableHead>操作</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell>{item.id}</TableCell>
                                    <TableCell>#{item.orderId}</TableCell>
                                    <TableCell>{LOGISTICS_PROVIDER_LABELS[item.provider] ?? item.provider}</TableCell>
                                    <TableCell className="font-mono text-xs">
                                        {item.waybillNo ?? item.flashOrderNo ?? '-'}
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant="secondary">{DELIVERY_STATUS_LABELS[item.status]}</Badge>
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex flex-wrap gap-1">
                                            {nextStatuses(item).map((status) => (
                                                <Button
                                                    key={status}
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={isSaving}
                                                    onClick={() => {
                                                        clearActionError()
                                                        handleTransition(item.id, status)
                                                    }}
                                                >
                                                    {DELIVERY_STATUS_LABELS[status]}
                                                </Button>
                                            ))}
                                        </div>
                                    </TableCell>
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
