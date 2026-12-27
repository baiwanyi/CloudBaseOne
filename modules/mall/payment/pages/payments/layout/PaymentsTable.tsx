/**
 * 支付记录表格：展示支付单号、订单、金额（分）、状态与网关查询操作。
 * 复用约定：数据与回调由 PaymentsPage 注入，状态标签取自 Payments.types。
 * 关键约束：无请求与业务状态；写操作进行中禁用行内按钮。
 */
'use client'

import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { PaymentItem } from '../../../../../../cloudfunctions/payment/payment.contracts'
import type { ReactElement } from 'react'
import { PAYMENT_STATUS_LABELS } from '../Payments.types'

export interface PaymentsTableProps {
    rows: PaymentItem[]
    isLoading: boolean
    isMutating: boolean
    keyword: string
    statusFilter: string
    channelFilter: string
    onKeywordChange: (value: string) => void
    onStatusFilterChange: (value: string) => void
    onChannelFilterChange: (value: string) => void
    onQueryGateway: (outTradeNo: string) => void
}

export const PaymentsTable = ({
    rows,
    isLoading,
    isMutating,
    keyword,
    statusFilter,
    channelFilter,
    onKeywordChange,
    onStatusFilterChange,
    onChannelFilterChange,
    onQueryGateway,
}: PaymentsTableProps): ReactElement => (
    <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
            <Input
                className="max-w-64"
                placeholder="搜索支付单号或订单号..."
                value={keyword}
                onChange={(event) => onKeywordChange(event.target.value)}
            />
            <Select
                value={statusFilter}
                onValueChange={(next) => {
                    if (next !== null) onStatusFilterChange(next)
                }}
            >
                <SelectTrigger className="w-36">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="all">全部状态</SelectItem>
                    {Object.entries(PAYMENT_STATUS_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                            {label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Select
                value={channelFilter}
                onValueChange={(next) => {
                    if (next !== null) onChannelFilterChange(next)
                }}
            >
                <SelectTrigger className="w-32">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="all">全部渠道</SelectItem>
                    <SelectItem value="WECHAT">微信支付</SelectItem>
                    <SelectItem value="ALIPAY">支付宝</SelectItem>
                </SelectContent>
            </Select>
        </div>
        {isLoading ? (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">暂无支付记录</p>
        ) : (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>支付单号</TableHead>
                        <TableHead className="w-28">订单号</TableHead>
                        <TableHead className="w-24">金额（分）</TableHead>
                        <TableHead className="w-24">状态</TableHead>
                        <TableHead className="w-24">渠道</TableHead>
                        <TableHead className="w-40">创建时间</TableHead>
                        <TableHead className="w-32">操作</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((item) => (
                        <TableRow key={item.id}>
                            <TableCell className="font-mono text-xs">{item.outTradeNo}</TableCell>
                            <TableCell className="font-mono text-xs">{item.orderNo}</TableCell>
                            <TableCell>{item.amountCents}</TableCell>
                            <TableCell>
                                <Badge variant={item.status === 'PAID' ? 'default' : 'secondary'}>
                                    {PAYMENT_STATUS_LABELS[item.status] ?? item.status}
                                </Badge>
                            </TableCell>
                            <TableCell>{item.channel}</TableCell>
                            <TableCell className="whitespace-nowrap text-xs">{item.createdAt}</TableCell>
                            <TableCell>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={isMutating}
                                    onClick={() => onQueryGateway(item.outTradeNo)}
                                >
                                    查询网关
                                </Button>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )}
    </div>
)
