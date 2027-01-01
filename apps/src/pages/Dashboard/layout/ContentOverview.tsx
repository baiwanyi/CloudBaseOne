/**
 * 内容概览小部件：汇总文章、发布状态与分类规模。
 * 复用约定：数据由 useContentOverviewQuery 提供，本组件仅承载展示分支与错误态。
 * 关键约束：仅展示白名单 DTO 的 total 与数量，不直连数据库；媒体文件统计由独立小部件按 file:manage 权限加载。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import type { WidgetProps } from '@apps/types/dashboard'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Progress } from '@components/ui/progress'
import { Skeleton } from '@components/ui/skeleton'
import { Alert } from '@packages/components/Alert'
import type { ReactNode } from 'react'
import { useContentOverviewQuery } from '../hook/useContentOverviewQuery'

function StatCard({ label, value, unit }: { label: string; value: number; unit?: string }): ReactNode {
    return (
        <Card size="sm">
            <CardContent className="flex flex-col gap-1">
                <CardDescription>{label}</CardDescription>
                <CardTitle className="text-2xl tabular-nums">
                    {value.toLocaleString()}
                    {unit === undefined ? null : (
                        <span className="ml-1 text-sm font-normal text-muted-foreground">{unit}</span>
                    )}
                </CardTitle>
            </CardContent>
        </Card>
    )
}

export const ContentOverview = ({ widget }: WidgetProps): ReactNode => {
    const { t } = useTranslation()
    const { data, isLoading, isError } = useContentOverviewQuery(widget.refreshInterval ?? 300)

    if (isError && data === undefined) {
        return <Alert title={t('dashboard.content.loadFailed')} variant="destructive" />
    }

    if (isLoading || !data) return <Skeleton className="h-32 w-full" />

    const publishedPercent = data.total > 0 ? Math.min((data.published / data.total) * 100, 100) : 0

    return (
        <Card>
            <CardHeader>
                <CardTitle>{t('dashboard.widget.content')}</CardTitle>
                <CardDescription>{t('dashboard.content.description')}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <StatCard
                        label={t('dashboard.content.total')}
                        value={data.total}
                        unit={t('dashboard.content.unit.article')}
                    />
                    <StatCard
                        label={t('dashboard.content.published')}
                        value={data.published}
                        unit={t('dashboard.content.unit.article')}
                    />
                    <StatCard
                        label={t('dashboard.content.draft')}
                        value={data.draft}
                        unit={t('dashboard.content.unit.article')}
                    />
                    <StatCard
                        label={t('dashboard.content.categories')}
                        value={data.categories}
                        unit={t('dashboard.content.unit.item')}
                    />
                </div>
                <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">{t('dashboard.content.publishRate')}</span>
                        <span className="tabular-nums">{publishedPercent.toFixed(1)}%</span>
                    </div>
                    <Progress value={publishedPercent} />
                </div>
            </CardContent>
        </Card>
    )
}
