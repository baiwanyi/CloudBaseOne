/**
 * 退款单表格：展示退款单号、金额（分）、状态与审批操作。
 * 复用约定：数据与回调由 RefundsPage 注入，审批按钮仅对待审批单展示。
 * 关键约束：无请求与业务状态；写操作进行中禁用行内按钮。
 */
'use client'

import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { RefundItem } from '../../../../../../cloudfunctions/payment/payment.contracts'
import type { ReactElement } from 'react'

const STATUS_LABELS: Readonly<Record<string, string>> = {
    APPLY: '待审批',
    AUDITED: '已审批待出款',
    SUCCESS: '退款成功',
    FAILED: '已拒绝',
}

export interface RefundsTableProps {
    rows: RefundItem[]
    isLoading: boolean
    isMutating: boolean
    statusFilter: string
    onStatusFilterChange: (value: string) => void
    onAudit: (id: number, approved: boolean) => void
}

export const RefundsTable = ({
    rows,
    isLoading,
    isMutating,
    statusFilter,
    onStatusFilterChange,
    onAudit,
}: RefundsTableProps): ReactElement => (
    <div className="flex flex-col gap-4">
        <Select
            value={statusFilter}
            onValueChange={(next) => {
                if (next !== null) onStatusFilterChange(next)
            }}
        >
            <SelectTrigger className="w-44">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value="all">全部状态</SelectItem>
                {Object.entries(STATUS_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                        {label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
        {isLoading ? (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">暂无退款单</p>
        ) : (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>退款单号</TableHead>
                        <TableHead className="w-24">金额（分）</TableHead>
                        <TableHead>原因</TableHead>
                        <TableHead className="w-32">状态</TableHead>
                        <TableHead className="w-28">申请人</TableHead>
                        <TableHead className="w-28">审批人</TableHead>
                        <TableHead className="w-40">操作</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((row) => (
                        <TableRow key={row.id}>
                            <TableCell className="font-mono text-xs">{row.refundNo}</TableCell>
                            <TableCell>{row.amountCents}</TableCell>
                            <TableCell className="max-w-64 truncate">{row.reason}</TableCell>
                            <TableCell>
                                <Badge variant={row.status === 'SUCCESS' ? 'default' : 'secondary'}>
                                    {STATUS_LABELS[row.status] ?? row.status}
                                </Badge>
                            </TableCell>
                            <TableCell>{row.applyBy ?? '-'}</TableCell>
                            <TableCell>{row.auditBy ?? '-'}</TableCell>
                            <TableCell>
                                {row.status === 'APPLY' ? (
                                    <div className="flex items-center gap-2">
                                        <Button size="sm" disabled={isMutating} onClick={() => onAudit(row.id, true)}>
                                            批准
                                        </Button>
                                        <Button
                                            variant="destructive"
                                            size="sm"
                                            disabled={isMutating}
                                            onClick={() => onAudit(row.id, false)}
                                        >
                                            拒绝
                                        </Button>
                                    </div>
                                ) : (
                                    '-'
                                )}
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )}
    </div>
)
