/**
 * 网关指标展示原子：指标卡、安全统计行与状态码徽章组。
 * 复用约定：接收白名单展示数据，不读取查询状态；色档位映射复用 metrics-format。
 * 关键约束：状态码徽章固定按 2xx/4xx/5xx 顺序展示，统计行仅在 highlight 时以警示色呈现。
 */
'use client'

import { Card, CardContent, CardDescription, CardTitle } from '@components/ui/card'
import { Badge } from '@packages/components/Badge'
import type { StatusBreakdown } from '@packages/contracts'
import type { ReactNode } from 'react'
import { toneClass, type MetricTone } from '../utils/metrics-format'

const STATUS_BADGE_ITEMS = [
    { key: '2xx', variant: 'default' },
    { key: '4xx', variant: 'secondary' },
    { key: '5xx', variant: 'destructive' },
] as const

interface MetricCardProps {
    label: string
    value: string
    unit?: string
    tone?: MetricTone
}

export function MetricCard({ label, value, unit, tone = 'default' }: MetricCardProps): ReactNode {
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

interface SecurityStatRowProps {
    label: string
    value: ReactNode
    highlight?: boolean
}

export function SecurityStatRow({ label, value, highlight = false }: SecurityStatRowProps): ReactNode {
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

interface StatusBreakdownBadgesProps {
    breakdown: StatusBreakdown
}

export function StatusBreakdownBadges({ breakdown }: StatusBreakdownBadgesProps): ReactNode {
    return (
        <div className="flex flex-wrap gap-2">
            {STATUS_BADGE_ITEMS.map((item) => (
                <Badge key={item.key} variant={item.variant}>
                    {item.key} {breakdown[item.key].toLocaleString()}
                </Badge>
            ))}
        </div>
    )
}
