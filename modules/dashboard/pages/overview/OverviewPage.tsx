/**
 * 经营概览与预估页：单请求预拉取经营日统计、预估快照、分析告警与场景统计。
 * 复用约定：服务端数据经 dashboardService 与 TanStack Query 管理，一次请求聚合多域数据。
 * 关键约束：金额整数分，统计与预估由服务端重算，页面只读不直接触发内部任务。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { formatCentsToYuan } from '@packages/shared-utils/amount'
import type { ReactElement } from 'react'
import { dashboardService } from '../../services/dashboard.service'

export default function OverviewPage(): ReactElement {
    const prefetchQuery = useQuery({
        queryKey: ['dashboard', 'prefetch'],
        queryFn: () => dashboardService.prefetch(),
    })
    const data = prefetchQuery.data

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>经营概览与预估</AppTitle>
                <AppDescription>单请求聚合经营日统计、移动均值预估、分析告警与场景访问统计</AppDescription>
            </AppHeader>
            {prefetchQuery.error instanceof Error && (
                <AppMessage title={prefetchQuery.error.message} variant="destructive" />
            )}
            <AppContent>
                <div className="flex flex-col gap-6">
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">经营日统计</h2>
                        {prefetchQuery.isLoading ? (
                            <Skeleton className="h-8 w-full" />
                        ) : (data?.dailyStats.length ?? 0) === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无经营统计</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>日期</TableHead>
                                        <TableHead>订单数</TableHead>
                                        <TableHead>实收金额</TableHead>
                                        <TableHead>退款金额</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {data?.dailyStats.map((row) => (
                                        <TableRow key={row.statDate}>
                                            <TableCell>{row.statDate}</TableCell>
                                            <TableCell>{row.orderCount}</TableCell>
                                            <TableCell>¥{formatCentsToYuan(row.paidAmountCents)}</TableCell>
                                            <TableCell>¥{formatCentsToYuan(row.refundCents)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </section>
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">经营预估快照</h2>
                        {(data?.forecasts.length ?? 0) === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无预估快照</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>预估日期</TableHead>
                                        <TableHead>周期</TableHead>
                                        <TableHead>预估金额</TableHead>
                                        <TableHead>模型</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {data?.forecasts.map((row) => (
                                        <TableRow key={row.id}>
                                            <TableCell>{row.forecastDate}</TableCell>
                                            <TableCell>{row.horizonDays} 天</TableCell>
                                            <TableCell>¥{formatCentsToYuan(row.predictedAmountCents)}</TableCell>
                                            <TableCell className="font-mono text-xs">{row.modelVersion}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </section>
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">分析告警</h2>
                        {(data?.alerts.length ?? 0) === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无分析告警</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>类型</TableHead>
                                        <TableHead>级别</TableHead>
                                        <TableHead>内容</TableHead>
                                        <TableHead>状态</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {data?.alerts.map((row) => (
                                        <TableRow key={row.id}>
                                            <TableCell>{row.alertType}</TableCell>
                                            <TableCell>
                                                <Badge variant={row.severity === 'CRITICAL' ? 'destructive' : 'default'}>
                                                    {row.severity}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>{row.message}</TableCell>
                                            <TableCell>{row.status === 0 ? '待处理' : '已处理'}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </section>
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">场景访问统计</h2>
                        {(data?.sceneStats.length ?? 0) === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无场景统计</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>日期</TableHead>
                                        <TableHead>场景码</TableHead>
                                        <TableHead>访问数</TableHead>
                                        <TableHead>成交额</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {data?.sceneStats.map((row) => (
                                        <TableRow key={`${row.statDate}-${row.sceneCode}`}>
                                            <TableCell>{row.statDate}</TableCell>
                                            <TableCell className="font-mono text-xs">{row.sceneCode}</TableCell>
                                            <TableCell>{row.visitCount}</TableCell>
                                            <TableCell>¥{formatCentsToYuan(row.amountCents)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </section>
                </div>
            </AppContent>
        </AppPage>
    )
}
