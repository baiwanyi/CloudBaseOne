/**
 * 网络状态卡片：以 health 路由探测结果实时展示链路可用性与往返耗时趋势。
 * 复用约定：数据由 useNetworkHealth 提供，图表基于 ChartContainer 与 Recharts，样式复用项目 shadcn 原语。
 * 关键约束：每 5 秒采样一次，仅保留最近 24 条；请求失败以曲线断点与异常提示呈现，不伪造延迟值。
 */
'use client'

import { IconWifi, IconWifiOff } from '@tabler/icons-react'
import { Area, AreaChart, XAxis, YAxis } from 'recharts'
import { useTranslation } from '@apps/hooks'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@components/ui/chart'
import { Skeleton } from '@components/ui/skeleton'
import { Alert } from '@packages/components/Alert'
import { Badge } from '@packages/components/Badge'
import type { ReactElement } from 'react'
import { useNetworkHealth } from '../hook/useNetworkHealth'

export function NetworkStatusCard(): ReactElement {
    const { t } = useTranslation()
    const { samples, latest, isLoading } = useNetworkHealth()
    const isHealthy = latest?.isHealthy ?? false
    const failedCount = samples.filter((sample) => !sample.isHealthy).length
    const latencyText = latest?.latencyMs === null || latest === undefined ? '—' : `${latest.latencyMs} ms`
    const latencyLabel = t('monitor.network.latencyLabel')
    const CHART_CONFIG = {
        latencyMs: { label: latencyLabel, color: 'var(--chart-1)' },
    } satisfies ChartConfig

    return (
        <Card>
            <CardHeader>
                <CardTitle>{t('monitor.network.title')}</CardTitle>
                <CardDescription>{t('monitor.network.description', { count: samples.length })}</CardDescription>
                <CardAction>
                    <Badge variant={isHealthy ? 'default' : 'destructive'}>
                        {isHealthy ? <IconWifi /> : <IconWifiOff />}
                        <span className="tabular-nums">{latencyText}</span>
                    </Badge>
                </CardAction>
            </CardHeader>
            <CardContent className="space-y-2">
                {isLoading ? (
                    <Skeleton className="h-40 w-full" />
                ) : (
                    <ChartContainer config={CHART_CONFIG} className="h-40 w-full">
                        <AreaChart data={samples} margin={{ left: 4, right: 8, top: 8, bottom: 0 }}>
                            <XAxis dataKey="time" tickLine={false} axisLine={false} minTickGap={16} />
                            <YAxis tickLine={false} axisLine={false} width={48} unit="ms" />
                            <ChartTooltip content={<ChartTooltipContent />} />
                            <Area
                                type="monotone"
                                dataKey="latencyMs"
                                name={latencyLabel}
                                stroke="var(--color-latencyMs)"
                                fill="var(--color-latencyMs)"
                                fillOpacity={0.15}
                            />
                        </AreaChart>
                    </ChartContainer>
                )}
                {failedCount > 0 && (
                    <Alert
                        title={t('monitor.network.failures', { count: samples.length, failed: failedCount })}
                        variant="destructive"
                    />
                )}
            </CardContent>
        </Card>
    )
}
