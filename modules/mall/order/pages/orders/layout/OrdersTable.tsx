/**
 * 订单列表表格：展示订单号、金额、状态、代理商与收货信息，承载筛选、发货与状态机动作。
 * 复用约定：数据与回调由 OrdersPage 注入，状态标签与动作来自 Orders.types / 契约常量。
 * 关键约束：无请求与业务状态；流转与发货进行中禁用行内按钮；取消与退款回调会联动库存回滚。
 */
'use client'

import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { formatCentsToYuan } from '@packages/fn/amount'
import type { OrderItem } from '../../../../../../cloudfunctions/order/order.contracts'
import type { ReactElement } from 'react'
import { ORDER_STATUS_LABELS, type OrderStatus } from '../../../../../../cloudfunctions/order/order.types'
import { ORDER_ACTIONS, ORDER_CHANNEL_LABELS, type OrderChannel } from '../Orders.types'

const STATUS_ENTRIES = Object.entries(ORDER_STATUS_LABELS)
const CHANNEL_ENTRIES = Object.entries(ORDER_CHANNEL_LABELS)

export interface OrdersTableProps {
    rows: OrderItem[]
    isLoading: boolean
    isMutating: boolean
    keyword: string
    statusFilter: OrderStatus | undefined
    channelFilter: OrderChannel | undefined
    agentFilter: number | null
    sceneFilter: number | null
    onKeywordChange: (keyword: string) => void
    onStatusFilterChange: (status: OrderStatus | undefined) => void
    onChannelFilterChange: (channel: OrderChannel | undefined) => void
    onAgentFilterChange: (agentId: number | null) => void
    onSceneFilterChange: (sceneId: number | null) => void
    onViewDetail: (id: number) => void
    onTransition: (id: number, status: OrderStatus) => void
    onShip: (id: number) => void
}

export const OrdersTable = ({
    rows,
    isLoading,
    isMutating,
    keyword,
    statusFilter,
    channelFilter,
    agentFilter,
    sceneFilter,
    onKeywordChange,
    onStatusFilterChange,
    onChannelFilterChange,
    onAgentFilterChange,
    onSceneFilterChange,
    onViewDetail,
    onTransition,
    onShip,
}: OrdersTableProps): ReactElement => {
    const parseOptionalId = (raw: string): number | null => {
        const value = Number(raw)
        return Number.isInteger(value) && value > 0 ? value : null
    }
    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
                <Input
                    className="max-w-56"
                    placeholder="搜索订单号或收货人..."
                    value={keyword}
                    onChange={(event) => onKeywordChange(event.target.value)}
                />
                <Select
                    value={statusFilter === undefined ? 'all' : String(statusFilter)}
                    onValueChange={(next) => {
                        if (next === null) return
                        onStatusFilterChange(next === 'all' ? undefined : (Number(next) as OrderStatus))
                    }}
                >
                    <SelectTrigger className="w-32">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">全部状态</SelectItem>
                        {STATUS_ENTRIES.map(([value, label]) => (
                            <SelectItem key={value} value={value}>
                                {label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Select
                    value={channelFilter ?? 'all'}
                    onValueChange={(next) => {
                        if (next === null) return
                        onChannelFilterChange(next === 'all' ? undefined : (next as OrderChannel))
                    }}
                >
                    <SelectTrigger className="w-32">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">全部来源</SelectItem>
                        {CHANNEL_ENTRIES.map(([value, label]) => (
                            <SelectItem key={value} value={value}>
                                {label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Input
                    className="w-32"
                    type="number"
                    min={1}
                    placeholder="代理商 ID"
                    value={agentFilter === null ? '' : String(agentFilter)}
                    onChange={(event) => onAgentFilterChange(parseOptionalId(event.target.value))}
                />
                <Input
                    className="w-32"
                    type="number"
                    min={1}
                    placeholder="场景 ID"
                    value={sceneFilter === null ? '' : String(sceneFilter)}
                    onChange={(event) => onSceneFilterChange(parseOptionalId(event.target.value))}
                />
            </div>
            {isLoading ? (
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                </div>
            ) : rows.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">暂无订单</p>
            ) : (
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>订单号</TableHead>
                            <TableHead className="w-20">来源</TableHead>
                            <TableHead className="w-32">金额</TableHead>
                            <TableHead className="w-24">状态</TableHead>
                            <TableHead className="w-20">件数</TableHead>
                            <TableHead className="w-24">代理商</TableHead>
                            <TableHead className="w-28">收货人</TableHead>
                            <TableHead className="w-40">创建时间</TableHead>
                            <TableHead>操作</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {rows.map((order) => (
                            <TableRow key={order.id}>
                                <TableCell className="font-mono text-xs">{order.orderNo}</TableCell>
                                <TableCell>{ORDER_CHANNEL_LABELS[order.channel ?? 'POS']}</TableCell>
                                <TableCell>
                                    ¥{formatCentsToYuan(order.totalAmountCents)}
                                    {order.channel === 'MALL' && order.freightFeeCents !== undefined && (
                                        <span className="block text-xs text-muted-foreground">
                                            含运费 ¥{formatCentsToYuan(order.freightFeeCents)}
                                        </span>
                                    )}
                                </TableCell>
                                <TableCell>
                                    <Badge
                                        variant={order.status === 6 || order.status === 7 ? 'destructive' : 'default'}
                                    >
                                        {ORDER_STATUS_LABELS[order.status]}
                                    </Badge>
                                </TableCell>
                                <TableCell>{order.itemCount ?? '-'}</TableCell>
                                <TableCell>{order.agentId ?? '-'}</TableCell>
                                <TableCell>{order.receiverName}</TableCell>
                                <TableCell className="whitespace-nowrap text-xs">{order.createdAt}</TableCell>
                                <TableCell>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Button variant="outline" size="sm" onClick={() => onViewDetail(order.id)}>
                                            详情
                                        </Button>
                                        {order.status === 2 && (
                                            <Button
                                                size="sm"
                                                disabled={isMutating}
                                                onClick={() => onShip(order.id)}
                                            >
                                                发货
                                            </Button>
                                        )}
                                        {ORDER_ACTIONS[order.status].map((action) => (
                                            <Button
                                                key={action.label}
                                                variant={
                                                    action.status === 6 || action.status === 7
                                                        ? 'destructive'
                                                        : 'outline'
                                                }
                                                size="sm"
                                                disabled={isMutating}
                                                onClick={() => onTransition(order.id, action.status)}
                                            >
                                                {action.label}
                                            </Button>
                                        ))}
                                    </div>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
        </div>
    )
}
