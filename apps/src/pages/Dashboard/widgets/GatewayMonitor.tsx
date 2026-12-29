/**
 * 网关监控小部件：展示 system 云函数实例的实时 QPS、错误率、延迟分布与慢请求。
 * 复用约定：数据经 dashboardService 由 TanStack Query 轮询，UI 复用项目 shadcn 原语与 @packages/contracts 契约。
 * 关键约束：指标取自单实例内存，实例回收后重新计数；展示型数据失败不即时重试，靠 60 秒轮询自然恢复。
 */
'use client'

import { IconLoader2, IconRefresh } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { dashboardService } from '@apps/services'
import type { WidgetProps } from '@apps/types/dashboard'
import { Alert, AlertDescription } from '@components/ui/alert'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Progress } from '@components/ui/progress'
import { Separator } from '@components/ui/separator'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { StatusBreakdown } from '@packages/contracts'
import type { ReactNode } from 'react'

const METRICS_STALE_TIME = 30_000
const LATENCY_MAX_MS = 5000

type MetricTone = 'default' | 'warn' | 'danger'

function toneClass(tone: MetricTone): string {
    if (tone === 'danger') return 'text-red-600'
    if (tone === 'warn') return 'text-amber-600'
    return 'text-foreground'
}

function MetricCard({
    label,
    value,
    unit,
    tone = 'default',
}: {
    label: string
    value: string
    unit?: string
    tone?: MetricTone
}): ReactNode {
    return (
        <Card>
            <CardContent className="flex flex-col gap-1">
                <CardDescription>{label}</CardDescription>
                <CardTitle className={`text-2xl ${toneClass(tone)}`}>
                    {value}
                    {unit === undefined ? null : (
                        <span className="ml-1 text-sm font-normal text-muted-foreground">{unit}</span>
                    )}
                </CardTitle>
            </CardContent>
        </Card>
    )
}

function formatUptime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '—'
    const total = Math.floor(seconds)
    const days = Math.floor(total / 86400)
    const hours = Math.floor((total % 86400) / 3600)
    const minutes = Math.floor((total % 3600) / 60)
    if (days > 0) return `${days}d ${hours}h`
    if (hours > 0) return `${hours}h ${minutes}m`
    return `${minutes}m`
}

function errorRateTone(rate: number): MetricTone {
    if (rate > 0.05) return 'danger'
    if (rate > 0.01) return 'warn'
    return 'default'
}

function latencyTone(ms: number): MetricTone {
    if (ms > 3000) return 'danger'
    if (ms > 1000) return 'warn'
    return 'default'
}

function activeRequestsTone(count: number): MetricTone {
    if (count > 100) return 'danger'
    if (count > 50) return 'warn'
    return 'default'
}

function SecurityStatRow({
    label,
    value,
    highlight = false,
}: {
    label: string
    value: ReactNode
    highlight?: boolean
}): ReactNode {
    return (
        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/50 px-3 py-2">
            <span className="text-sm text-muted-foreground">{label}</span>
            {highlight ? (
                <Badge variant="destructive">{value}</Badge>
            ) : (
                <span className="text-sm font-medium whitespace-nowrap tabular-nums">{value}</span>
            )}
        </div>
    )
}

function StatusBreakdownBadges({ breakdown }: { breakdown: StatusBreakdown }): ReactNode {
    const items = [
        { key: '2xx' as const, variant: 'default' as const },
        { key: '4xx' as const, variant: 'secondary' as const },
        { key: '5xx' as const, variant: 'destructive' as const },
    ]
    return (
        <div className="flex flex-wrap gap-2">
            {items.map((item) => (
                <Badge key={item.key} variant={item.variant}>
                    {item.key} {breakdown[item.key].toLocaleString()}
                </Badge>
            ))}
        </div>
    )
}

export const GatewayMonitor = ({ widget }: WidgetProps): ReactNode => {
    const {
        data: metrics,
        isLoading,
        isError,
        isRefetching,
        refetch,
    } = useQuery({
        queryKey: ['monitor', 'snapshot'],
        queryFn: ({ signal }) => dashboardService.monitor(signal),
        refetchInterval: (widget.refreshInterval ?? 60) * 1000,
        staleTime: METRICS_STALE_TIME,
        retry: 0,
    })

    if (isError && metrics === undefined) {
        return (
            <Alert variant="destructive">
                <AlertDescription>监控数据加载失败，请稍后重试或检查网关服务状态</AlertDescription>
            </Alert>
        )
    }

    if (isLoading || !metrics) {
        return (
            <div className="space-y-4">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-40 w-full" />
            </div>
        )
    }

    const latencyRows = [
        { label: 'P50', value: metrics.latencyP50 },
        { label: 'P90', value: metrics.latencyP90 },
        { label: 'P95', value: metrics.latencyP95 },
        { label: 'P99', value: metrics.latencyP99 },
    ]

    return (
        <Card>
            <CardHeader>
                <CardTitle>网关监控</CardTitle>
                <CardDescription>system 云函数实时运行指标</CardDescription>
                <CardAction>
                    <Button variant="outline" size="sm" disabled={isRefetching} onClick={() => void refetch()}>
                        {isRefetching ? <IconLoader2 className="size-4 animate-spin" /> : <IconRefresh className="size-4" />}
                        {isRefetching ? '刷新中' : '刷新'}
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
                    <MetricCard label="QPS" value={metrics.currentQPS.toFixed(1)} unit="/s" />
                    <MetricCard
                        label="错误率"
                        value={`${(metrics.errorRate * 100).toFixed(2)}%`}
                        tone={errorRateTone(metrics.errorRate)}
                    />
                    <MetricCard
                        label="P95 延迟"
                        value={metrics.latencyP95.toFixed(2)}
                        unit="ms"
                        tone={latencyTone(metrics.latencyP95)}
                    />
                    <MetricCard
                        label="活跃请求"
                        value={String(metrics.activeRequests)}
                        tone={activeRequestsTone(metrics.activeRequests)}
                    />
                    <MetricCard label="运行时间" value={formatUptime(metrics.uptime)} />
                </div>

                <Separator />

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <Card size="sm">
                        <CardHeader>
                            <CardTitle>总请求数</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <div className="text-3xl font-bold tabular-nums">
                                {metrics.totalRequests.toLocaleString()}
                            </div>
                            <StatusBreakdownBadges breakdown={metrics.statusBreakdown} />
                        </CardContent>
                    </Card>

                    <Card size="sm" className="md:col-span-2">
                        <CardHeader>
                            <CardTitle>延迟分布</CardTitle>
                            <CardDescription>P50–P99 响应耗时（ms）</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            {latencyRows.map((row) => (
                                <div key={row.label} className="flex items-center gap-2">
                                    <span className="w-10 text-sm text-muted-foreground">{row.label}</span>
                                    <Progress
                                        value={Math.min((row.value / LATENCY_MAX_MS) * 100, 100)}
                                        className="flex-1"
                                    />
                                    <span className="w-16 text-right text-sm tabular-nums">{row.value.toFixed(2)}ms</span>
                                </div>
                            ))}
                        </CardContent>
                    </Card>

                    <Card size="sm">
                        <CardHeader>
                            <CardTitle>安全统计</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-2">
                            <SecurityStatRow
                                label="限流拦截"
                                value={metrics.rateLimited}
                                highlight={metrics.rateLimited > 0}
                            />
                            <SecurityStatRow
                                label="未授权访问"
                                value={metrics.unauthorized}
                                highlight={metrics.unauthorized > 0}
                            />
                            <SecurityStatRow label="内存使用" value={`${metrics.memoryUsageMB}MB`} />
                        </CardContent>
                    </Card>
                </div>

                <Separator />

                <div className="space-y-2">
                    <span className="text-muted-foreground">慢请求（最近 {metrics.slowRequests.length} 条）</span>
                    {metrics.slowRequests.length === 0 ? (
                        <p className="py-4 text-center text-sm text-muted-foreground">暂无慢请求</p>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>时间</TableHead>
                                    <TableHead>路径</TableHead>
                                    <TableHead>方法</TableHead>
                                    <TableHead className="text-right">耗时</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {metrics.slowRequests.map((row) => (
                                    <TableRow key={row.requestId}>
                                        <TableCell className="text-gray-400">
                                            {new Date(row.timestamp).toLocaleTimeString()}
                                        </TableCell>
                                        <TableCell className="font-mono">{row.path}</TableCell>
                                        <TableCell>{row.method}</TableCell>
                                        <TableCell className="text-right font-bold text-red-600">
                                            {(row.durationMs / 1000).toFixed(1)}s
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </div>
            </CardContent>
        </Card>
    )
}

export default GatewayMonitor
