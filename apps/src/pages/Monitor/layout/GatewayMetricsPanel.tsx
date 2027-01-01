/**
 * 网关指标面板：编排核心指标、请求分布、延迟分位、安全统计与慢请求列表。
 * 复用约定：纯展示组件，仅接收 MetricsSnapshot；指标原子与慢请求列表分别由同目录子组件承载。
 * 关键约束：延迟进度条按 5000ms 上限归一化，超出上限时仍显示真实数值。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Progress } from '@components/ui/progress'
import { Separator } from '@components/ui/separator'
import type { MetricsSnapshot } from '@packages/contracts'
import { MetricCard, SecurityStatRow, StatusBreakdownBadges } from './MonitorMetricPrimitives'
import { SlowRequestsTable } from './SlowRequestsTable'
import type { ReactElement } from 'react'
import { formatUptime, resolveMetricTone } from '../utils/metrics-format'

const LATENCY_MAX_MS = 5000

const LATENCY_ROWS = [
    { label: 'P50', key: 'latencyP50' },
    { label: 'P90', key: 'latencyP90' },
    { label: 'P95', key: 'latencyP95' },
    { label: 'P99', key: 'latencyP99' },
] as const

interface GatewayMetricsPanelProps {
    metrics: MetricsSnapshot
}

export function GatewayMetricsPanel({ metrics }: GatewayMetricsPanelProps): ReactElement {
    const { t } = useTranslation()
    return (
        <div className="flex flex-col gap-4 text-sm">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
                <MetricCard label="QPS" value={metrics.currentQPS.toFixed(1)} unit="/s" />
                <MetricCard
                    label={t('monitor.metric.errorRate')}
                    value={`${(metrics.errorRate * 100).toFixed(2)}%`}
                    tone={resolveMetricTone(metrics.errorRate, 0.01, 0.05)}
                />
                <MetricCard
                    label={t('monitor.metric.p95Latency')}
                    value={metrics.latencyP95.toFixed(2)}
                    unit="ms"
                    tone={resolveMetricTone(metrics.latencyP95, 1000, 3000)}
                />
                <MetricCard
                    label={t('monitor.metric.activeRequests')}
                    value={String(metrics.activeRequests)}
                    tone={resolveMetricTone(metrics.activeRequests, 50, 100)}
                />
                <MetricCard label={t('monitor.metric.uptime')} value={formatUptime(metrics.uptime)} />
            </div>

            <Separator />

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <Card size="sm">
                    <CardHeader>
                        <CardTitle>{t('monitor.card.totalRequests')}</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="text-3xl font-bold tabular-nums">{metrics.totalRequests.toLocaleString()}</div>
                        <StatusBreakdownBadges breakdown={metrics.statusBreakdown} />
                    </CardContent>
                </Card>

                <Card size="sm" className="md:col-span-2">
                    <CardHeader>
                        <CardTitle>{t('monitor.card.latency')}</CardTitle>
                        <CardDescription>{t('monitor.card.latencyDescription')}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {LATENCY_ROWS.map((row) => {
                            const value = metrics[row.key]
                            return (
                                <div key={row.label} className="flex items-center gap-2">
                                    <span className="w-10 text-sm text-muted-foreground">{row.label}</span>
                                    <Progress
                                        value={Math.min((value / LATENCY_MAX_MS) * 100, 100)}
                                        className="flex-1"
                                    />
                                    <span className="w-16 text-right text-sm tabular-nums">{value.toFixed(2)}ms</span>
                                </div>
                            )
                        })}
                    </CardContent>
                </Card>

                <Card size="sm">
                    <CardHeader>
                        <CardTitle>{t('monitor.card.security')}</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                        <SecurityStatRow
                            label={t('monitor.metric.rateLimited')}
                            value={metrics.rateLimited}
                            highlight={metrics.rateLimited > 0}
                        />
                        <SecurityStatRow
                            label={t('monitor.metric.unauthorized')}
                            value={metrics.unauthorized}
                            highlight={metrics.unauthorized > 0}
                        />
                        <SecurityStatRow label={t('monitor.metric.memory')} value={`${metrics.memoryUsageMB}MB`} />
                    </CardContent>
                </Card>
            </div>

            <Separator />

            <SlowRequestsTable requests={metrics.slowRequests} />
        </div>
    )
}
