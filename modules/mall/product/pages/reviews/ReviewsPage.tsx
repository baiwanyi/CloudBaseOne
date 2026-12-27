/**
 * 评价审核与统计页：按状态筛选评价队列，执行通过/拒绝审核并查看商品评价统计。
 * 复用约定：服务端数据经 reviewService 与 TanStack Query 管理，写权限按 product:update 判定。
 * 关键约束：审核人与回复操作人由服务端会话推导；统计与队列均按租户隔离。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactElement } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PermissionCode } from '@packages/contracts/permission'
import type { ReviewStatus } from '../../../../../cloudfunctions/product/product.contracts'
import { reviewService } from '../../services/review.service'

const STATUS_LABELS: Readonly<Record<ReviewStatus, string>> = {
    0: '待审核',
    1: '已通过',
    2: '已拒绝',
}

export default function ReviewsPage(): ReactElement {
    const queryClient = useQueryClient()
    const permissionKeys = useMemo(() => getPermissionKeys(), [])
    const canAudit = permissionKeys.includes(PermissionCode.PRODUCT_UPDATE)
    const [statusFilter, setStatusFilter] = useState<ReviewStatus | undefined>(undefined)
    const [statsSpuInput, setStatsSpuInput] = useState('')
    const statsSpuId = /^\d+$/u.test(statsSpuInput.trim()) ? Number(statsSpuInput.trim()) : null

    const listQuery = useQuery({
        queryKey: ['product-reviews', 'list', statusFilter ?? 'all'],
        queryFn: () => reviewService.listReviews({ status: statusFilter }),
    })
    const statsQuery = useQuery({
        queryKey: ['product-reviews', 'stats', statsSpuId],
        queryFn: () => reviewService.getStats(statsSpuId ?? 0),
        enabled: statsSpuId !== null,
    })
    const auditMutation = useMutation({
        mutationFn: (input: { id: number; status: 1 | 2 }) => reviewService.auditReview(input),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ['product-reviews'] })
        },
    })
    const errorMessage =
        listQuery.error instanceof Error
            ? listQuery.error.message
            : statsQuery.error instanceof Error
              ? statsQuery.error.message
              : auditMutation.error instanceof Error
                ? auditMutation.error.message
                : null

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>评价审核</AppTitle>
                <AppDescription>审核商城商品评价，查看商品评分、图片与商家回复统计</AppDescription>
            </AppHeader>
            {errorMessage !== null && <AppMessage title={errorMessage} variant="destructive" />}
            <AppContent>
                <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <Select
                            value={statusFilter === undefined ? 'all' : String(statusFilter)}
                            onValueChange={(next) => {
                                if (next === null) return
                                setStatusFilter(next === 'all' ? undefined : (Number(next) as ReviewStatus))
                            }}
                        >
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
                        <Input
                            className="w-36"
                            type="number"
                            min={1}
                            placeholder="商品 SPU ID"
                            value={statsSpuInput}
                            onChange={(event) => setStatsSpuInput(event.target.value)}
                        />
                        {statsQuery.data !== undefined && (
                            <span className="text-sm text-muted-foreground">
                                评价 {statsQuery.data.reviewCount} 条 · 好评 {statsQuery.data.goodCount} 条 · 均分{' '}
                                {statsQuery.data.avgRating} · 图片 {statsQuery.data.imageCount} · 回复{' '}
                                {statsQuery.data.replyCount}
                            </span>
                        )}
                    </div>
                    {listQuery.isLoading ? (
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-8 w-full" />
                            <Skeleton className="h-8 w-full" />
                        </div>
                    ) : (listQuery.data?.items.length ?? 0) === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">暂无评价</p>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-16">ID</TableHead>
                                    <TableHead className="w-24">商品</TableHead>
                                    <TableHead className="w-20">评分</TableHead>
                                    <TableHead>内容</TableHead>
                                    <TableHead className="w-20">图片</TableHead>
                                    <TableHead>商家回复</TableHead>
                                    <TableHead className="w-24">状态</TableHead>
                                    <TableHead>操作</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {listQuery.data?.items.map((row) => (
                                    <TableRow key={row.id}>
                                        <TableCell>{row.id}</TableCell>
                                        <TableCell>{row.spuId}</TableCell>
                                        <TableCell>{row.rating} 星</TableCell>
                                        <TableCell className="max-w-64 truncate">{row.content}</TableCell>
                                        <TableCell>{row.imageFileIds.length}</TableCell>
                                        <TableCell className="max-w-48 truncate">{row.reply?.content ?? '-'}</TableCell>
                                        <TableCell>
                                            <Badge variant={row.status === 2 ? 'destructive' : 'default'}>
                                                {STATUS_LABELS[row.status]}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>
                                            {row.status === 0 && canAudit ? (
                                                <div className="flex gap-2">
                                                    <Button
                                                        size="sm"
                                                        disabled={auditMutation.isPending}
                                                        onClick={() => auditMutation.mutate({ id: row.id, status: 1 })}
                                                    >
                                                        通过
                                                    </Button>
                                                    <Button
                                                        size="sm"
                                                        variant="destructive"
                                                        disabled={auditMutation.isPending}
                                                        onClick={() => auditMutation.mutate({ id: row.id, status: 2 })}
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
            </AppContent>
        </AppPage>
    )
}
