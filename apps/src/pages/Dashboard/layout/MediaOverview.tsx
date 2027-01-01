/**
 * 媒体资源概览小部件：展示当前租户文件库中的媒体文件总数。
 * 复用约定：数据由 useMediaOverviewQuery 提供，本组件仅承载展示分支与错误态。
 * 关键约束：仅读取白名单 DTO 的 totalFiles 计数，不返回文件明细或存储凭证；首次加载失败显示错误态而非持续加载。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import type { WidgetProps } from '@apps/types/dashboard'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import { Alert } from '@packages/components/Alert'
import type { ReactNode } from 'react'
import { useMediaOverviewQuery } from '../hook/useMediaOverviewQuery'

export const MediaOverview = ({ widget }: WidgetProps): ReactNode => {
    const { t } = useTranslation()
    const { data, isLoading, isError } = useMediaOverviewQuery(widget.refreshInterval ?? 300)

    if (isError && data === undefined) {
        return <Alert title={t('dashboard.media.loadFailed')} variant="destructive" />
    }

    if (isLoading || !data) return <Skeleton className="h-32 w-full" />

    return (
        <Card>
            <CardHeader>
                <CardTitle>{t('dashboard.widget.media')}</CardTitle>
                <CardDescription>{t('dashboard.media.description')}</CardDescription>
            </CardHeader>
            <CardContent className="text-sm">
                <div className="flex items-baseline justify-between">
                    <span className="text-muted-foreground">{t('dashboard.media.files')}</span>
                    <strong className="text-2xl tabular-nums">{data.totalFiles.toLocaleString()}</strong>
                </div>
            </CardContent>
        </Card>
    )
}
