/**
 * 对账差异表格：展示网关金额、本地金额（分）与差异类型，并展示支付接入掩码配置。
 * 复用约定：数据与分页回调由 ReconciliationPage 注入，分页条复用 PaginationBar。
 * 关键约束：无请求与业务状态；仅展示银行卡后四位等掩码字段。
 */
'use client'

import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import type { PaymentConfigItem, ReconciliationItem } from '../../../payment.contracts'
import type { ReactElement } from 'react'

export interface ReconciliationTableProps {
    rows: ReconciliationItem[]
    config: PaymentConfigItem | null
    isLoading: boolean
    page: number
    totalPages: number
    onPageChange: (page: number) => void
}

export const ReconciliationTable = ({
    rows,
    config,
    isLoading,
    page,
    totalPages,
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
                            <TableCell>{row.status}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )}
        <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={onPageChange} />
    </div>
)
