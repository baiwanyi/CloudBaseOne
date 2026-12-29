/**
 * 媒体资源概览小部件：展示当前租户文件库中的媒体文件总数。
 * 复用约定：复用 fileService.usage 只读端点，由 TanStack Query 轮询与缓存，权限与后端 file:manage 守卫一致。
 * 关键约束：仅读取白名单 DTO 的 totalFiles 计数，不返回文件明细或存储凭证；首次加载失败显示错误态而非持续加载。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { fileService } from '@apps/services'
import type { WidgetProps } from '@apps/types/dashboard'
import { Alert, AlertDescription } from '@components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import type { ReactNode } from 'react'

export const MediaOverview = ({ widget }: WidgetProps): ReactNode => {
    const { data, isLoading, isError } = useQuery({
        queryKey: ['dashboard', 'media-overview'],
        queryFn: ({ signal }) => fileService.usage(signal),
        refetchInterval: (widget.refreshInterval ?? 300) * 1000,
        staleTime: 60_000,
        retry: 0,
    })

    if (isError && data === undefined) {
        return (
            <Alert variant="destructive">
                <AlertDescription>媒体统计加载失败，请检查文件服务或稍后重试</AlertDescription>
            </Alert>
        )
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

export default MediaOverview
