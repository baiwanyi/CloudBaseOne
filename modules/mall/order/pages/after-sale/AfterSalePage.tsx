/**
 * 售后审核队列页：按状态筛选售后单，执行双人分离的通过/拒绝审核并展示审计差异。
 * 复用约定：服务端数据经 orderService 与 TanStack Query 管理，写权限按 order:update 判定。
 * 关键约束：审核通过由服务端原路退款并幂等回退三条会员账本；前端不构造审批人身份。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactElement } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { PermissionCode } from '@packages/contracts/permission'
import { formatCentsToYuan } from '@packages/fn/amount'
import type { AfterSaleStatus, AfterSaleType } from '../../../../../cloudfunctions/order/order.contracts'
import { orderService } from '../../services/order.service'

const PAGE_SIZE = 20

const TYPE_LABELS: Readonly<Record<AfterSaleType, string>> = {
    REFUND_ONLY: '仅退款',
    RETURN_REFUND: '退货退款',
}

const STATUS_LABELS: Readonly<Record<AfterSaleStatus, string>> = {
    0: '待审核',
    1: '已通过',
    2: '已拒绝',
}

export default function AfterSalePage(): ReactElement {
    const queryClient = useQueryClient()
    const permissionKeys = useMemo(() => getPermissionKeys(), [])
    const canAudit = permissionKeys.includes(PermissionCode.ORDER_UPDATE)
    const [statusFilter, setStatusFilter] = useState<AfterSaleStatus | undefined>(undefined)
    const [page, setPage] = useState(1)

    const listQuery = useQuery({
        queryKey: ['after-sale', 'list', statusFilter ?? 'all', page],
        queryFn: () =>
            orderService.listAfterSales({
                page,
                pageSize: PAGE_SIZE,
                ...(statusFilter === undefined ? {} : { status: statusFilter }),
            }),
    })
    const auditMutation = useMutation({
        mutationFn: (input: { id: number; approved: boolean }) => orderService.auditAfterSale(input),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ['after-sale', 'list'] })
        },
    })
    const errorMessage =
        listQuery.error instanceof Error
            ? listQuery.error.message
            : auditMutation.error instanceof Error
              ? auditMutation.error.message
              : null
    const totalPages = Math.max(1, Math.ceil((listQuery.data?.total ?? 0) / PAGE_SIZE))

    const handleStatusChange = (next: string | null): void => {
        if (next === null) return
        setStatusFilter(next === 'all' ? undefined : (Number(next) as AfterSaleStatus))
        setPage(1)
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>售后审核</AppTitle>
                <AppDescription>审核商城仅退款与退货退款申请，通过后原路退款并回退会员资产</AppDescription>
            </AppHeader>
            {errorMessage !== null && <AppMessage title={errorMessage} variant="destructive" />}
            <AppContent>
                <div className="flex flex-col gap-4">
                    <Select value={statusFilter === undefined ? 'all' : String(statusFilter)} onValueChange={handleStatusChange}>
                        <SelectTrigger className="w-36">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">全部状态</SelectItem>
                            <SelectItem value="0">待审核</SelectItem>
                            <SelectItem value="1">已通过</SelectItem>
                            <SelectItem value="2">已拒绝</SelectItem>
                        </SelectContent>
                    </Select>
                    {listQuery.isLoading ? (
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-8 w-full" />
                            <Skeleton className="h-8 w-full" />
                        </div>
                    ) : (listQuery.data?.items.length ?? 0) === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">暂无售后申请</p>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-16">ID</TableHead>
                                    <TableHead className="w-20">订单</TableHead>
                                    <TableHead className="w-24">类型</TableHead>
                                    <TableHead>原因</TableHead>
                                    <TableHead className="w-28">退款金额</TableHead>
                                    <TableHead className="w-28">提交人</TableHead>
                                    <TableHead className="w-28">审批人</TableHead>
                                    <TableHead className="w-24">状态</TableHead>
                                    <TableHead>审计差异</TableHead>
                                    <TableHead>操作</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {listQuery.data?.items.map((row) => (
                                    <TableRow key={row.id}>
                                        <TableCell>{row.id}</TableCell>
                                        <TableCell>{row.orderId}</TableCell>
                                        <TableCell>{TYPE_LABELS[row.type]}</TableCell>
                                        <TableCell className="max-w-56 truncate">{row.reason}</TableCell>
                                        <TableCell>¥{formatCentsToYuan(row.refundAmountCents)}</TableCell>
                                        <TableCell>{row.submitBy}</TableCell>
                                        <TableCell>{row.auditBy ?? '-'}</TableCell>
                                        <TableCell>
                                            <Badge variant={row.status === 2 ? 'destructive' : 'default'}>
                                                {STATUS_LABELS[row.status]}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="max-w-56 truncate font-mono text-xs">
                                            {row.auditDiffJson === null ? '-' : JSON.stringify(row.auditDiffJson)}
                                        </TableCell>
                                        <TableCell>
                                            {row.status === 0 && canAudit ? (
                                                <div className="flex gap-2">
                                                    <Button
                                                        size="sm"
                                                        disabled={auditMutation.isPending}
                                                        onClick={() =>
                                                            auditMutation.mutate({ id: row.id, approved: true })
                                                        }
                                                    >
                                                        通过
                                                    </Button>
                                                    <Button
                                                        size="sm"
                                                        variant="destructive"
                                                        disabled={auditMutation.isPending}
                                                        onClick={() =>
                                                            auditMutation.mutate({ id: row.id, approved: false })
                                                        }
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
                    <PaginationBar page={page} totalPages={totalPages} isDisabled={listQuery.isLoading} onPageChange={setPage} />
                </div>
            </AppContent>
        </AppPage>
    )
}
