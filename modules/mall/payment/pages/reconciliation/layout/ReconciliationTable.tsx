/**
 * 对账差异表格：按状态筛选展示差异金额与处理信息，承载待处理差异标记并展示支付接入掩码配置。
 * 复用约定：数据与回调由 ReconciliationPage 注入，分页条复用 PaginationBar，状态标签取自 payment.contracts。
 * 关键约束：无请求与业务状态；仅展示银行卡后四位等掩码字段，已处理项不可再次标记。
 */
'use client'

import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import type { PaymentConfigItem, ReconciliationItem, ReconciliationStatus } from '../../../../../../cloudfunctions/payment/payment.contracts'
import type { ReactElement } from 'react'
import { RECONCILIATION_STATUS_LABELS } from '../../../../../../cloudfunctions/payment/payment.contracts'

export interface ReconciliationTableProps {
    rows: ReconciliationItem[]
    config: PaymentConfigItem | null
    isLoading: boolean
    isResolving: boolean
    statusFilter: ReconciliationStatus | undefined
    page: number
    totalPages: number
    onStatusFilterChange: (status: ReconciliationStatus | undefined) => void
    onResolve: (id: number, status: 'RESOLVED' | 'IGNORED') => void
    onPageChange: (page: number) => void
}

function parseStatusFilter(value: string): ReconciliationStatus | undefined {
    if (value === 'OPEN') return 'OPEN'
    if (value === 'RESOLVED') return 'RESOLVED'
    if (value === 'IGNORED') return 'IGNORED'
    return undefined
}

export const ReconciliationTable = ({
    rows,
    config,
    isLoading,
    isResolving,
    statusFilter,
    page,
    totalPages,
    onStatusFilterChange,
    onResolve,
    onPageChange,
}: ReconciliationTableProps): ReactElement => (
    <div className="flex flex-col gap-4">
        {config !== null && (
            <Card>
                <CardHeader>
                    <CardTitle>支付接入配置（掩码）</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-2 text-sm md:grid-cols-2">
                    <span>接入方式：{config.accessMode}</span>
                    <span>结算状态：{config.settlementStatus}</span>
                    <span>商户号掩码：{config.mchIdMasked ?? '-'}</span>
                    <span>结算卡后四位：{config.bankCardLast4 ?? '-'}</span>
                    <span>开户行：{config.bankName ?? '-'}</span>
                    <span>
                        最近更新：{config.updatedBy ?? '-'} {config.updatedAt}
                    </span>
                </CardContent>
            </Card>
        )}
        <div className="flex flex-wrap items-center gap-2">
            <Select
                value={statusFilter === undefined ? 'all' : statusFilter}
                onValueChange={(next) => {
                    if (next === null) return
                    onStatusFilterChange(next === 'all' ? undefined : parseStatusFilter(next))
                }}
            >
                <SelectTrigger className="w-36">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="all">全部状态</SelectItem>
                    <SelectItem value="OPEN">{RECONCILIATION_STATUS_LABELS.OPEN}</SelectItem>
                    <SelectItem value="RESOLVED">{RECONCILIATION_STATUS_LABELS.RESOLVED}</SelectItem>
                    <SelectItem value="IGNORED">{RECONCILIATION_STATUS_LABELS.IGNORED}</SelectItem>
                </SelectContent>
            </Select>
        </div>
        {isLoading ? (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">暂无对账差异</p>
        ) : (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>对账日期</TableHead>
                        <TableHead>渠道</TableHead>
                        <TableHead>订单号</TableHead>
                        <TableHead>网关金额（分）</TableHead>
                        <TableHead>本地金额（分）</TableHead>
                        <TableHead>差异类型</TableHead>
                        <TableHead>状态</TableHead>
                        <TableHead>处理人</TableHead>
                        <TableHead>处理时间</TableHead>
                        <TableHead>备注</TableHead>
                        <TableHead>操作</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((row) => (
                        <TableRow key={row.id}>
                            <TableCell>{row.date}</TableCell>
                            <TableCell>{row.channel}</TableCell>
                            <TableCell className="font-mono text-xs">{row.orderNo}</TableCell>
                            <TableCell>{row.gatewayAmountCents}</TableCell>
                            <TableCell>{row.localAmountCents}</TableCell>
                            <TableCell>{row.diffType}</TableCell>
                            <TableCell>
                                <Badge variant={row.status === 'OPEN' ? 'default' : 'secondary'}>
                                    {RECONCILIATION_STATUS_LABELS[row.status]}
                                </Badge>
                            </TableCell>
                            <TableCell className="text-xs">{row.resolvedBy ?? '-'}</TableCell>
                            <TableCell className="whitespace-nowrap text-xs">{row.resolvedAt ?? '-'}</TableCell>
                            <TableCell className="text-xs">{row.note ?? '-'}</TableCell>
                            <TableCell>
                                {row.status === 'OPEN' ? (
                                    <div className="flex items-center gap-2">
                                        <Button
                                            size="sm"
                                            disabled={isResolving}
                                            onClick={() => onResolve(row.id, 'RESOLVED')}
                                        >
                                            已处理
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={isResolving}
                                            onClick={() => onResolve(row.id, 'IGNORED')}
                                        >
                                            忽略
                                        </Button>
                                    </div>
                                ) : (
                                    <span className="text-xs text-muted-foreground">-</span>
                                )}
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )}
        <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={onPageChange} />
    </div>
)
