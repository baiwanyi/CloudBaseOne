/**
 * 媒体资源概览小部件：展示当前租户文件库中的媒体文件总数。
 * 复用约定：数据由 useMediaOverviewQuery 提供，本组件仅承载展示分支与错误态。
 * 关键约束：仅读取白名单 DTO 的 totalFiles 计数，不返回文件明细或存储凭证；首次加载失败显示错误态而非持续加载。
 */
'use client'

import type { WidgetProps } from '@apps/types/dashboard'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import { Alert } from '@packages/components/Alert'
import type { ReactNode } from 'react'
import { useMediaOverviewQuery } from '../hook/useMediaOverviewQuery'

export const MediaOverview = ({ widget }: WidgetProps): ReactNode => {
    const { data, isLoading, isError } = useMediaOverviewQuery(widget.refreshInterval ?? 300)

    if (isError && data === undefined) {
        return <Alert title="媒体统计加载失败，请检查文件服务或稍后重试" variant="destructive" />
    }

    if (isLoading || !data) return <Skeleton className="h-32 w-full" />

    return (
        <Card>
            <CardHeader>
                <CardTitle>媒体资源</CardTitle>
                <CardDescription>文件库资源规模</CardDescription>
            </CardHeader>
            <CardContent className="text-sm">
                <div className="flex items-baseline justify-between">
                    <span className="text-muted-foreground">媒体文件</span>
                    <strong className="text-2xl tabular-nums">{data.totalFiles.toLocaleString()}</strong>
                </div>
            </CardContent>
        </Card>
    )
}
