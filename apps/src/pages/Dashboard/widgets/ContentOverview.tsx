/**
 * 内容概览小部件：汇总文章、发布状态、分类与媒体资源规模。
 * 复用约定：全部复用 contentAdminService 现有只读端点，由 TanStack Query 并行聚合与缓存。
 * 关键约束：仅读取 @packages/contracts 白名单 DTO 的 total 与数量，不直连数据库；失败不即时重试，靠轮询恢复。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { contentAdminService, fileService } from '@apps/services'
import { Alert, AlertDescription } from '@components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Progress } from '@components/ui/progress'
import { Skeleton } from '@components/ui/skeleton'
import type { ReactNode } from 'react'

const CONTENT_POLL_INTERVAL = 300_000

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

export const ContentOverview = (): ReactNode => {
    const { data, isLoading, isError } = useQuery({
        queryKey: ['dashboard', 'content-overview'],
        queryFn: async () => {
            const [all, published, draft, categories, usage] = await Promise.all([
                contentAdminService.list('post', ''),
                contentAdminService.list('post', 'published'),
                contentAdminService.list('post', 'draft'),
                contentAdminService.terms('category'),
                fileService.usage(),
            ])
            return {
                total: all.total,
                published: published.total,
                draft: draft.total,
                categories: categories.items.length,
                media: usage.totalFiles,
            }
        },
        refetchInterval: CONTENT_POLL_INTERVAL,
        staleTime: 60_000,
        retry: 0,
    })

    if (isLoading || !data) return <Skeleton className="h-32 w-full" />

    if (isError) {
        return (
            <Alert variant="destructive">
                <AlertDescription>内容概览加载失败，请检查内容服务或稍后重试</AlertDescription>
            </Alert>
        )
    }

    const publishedPercent = data.total > 0 ? Math.min((data.published / data.total) * 100, 100) : 0

    return (
        <Card>
            <CardHeader>
                <CardTitle>内容概览</CardTitle>
                <CardDescription>文章、分类与媒体资源统计</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                    <StatCard label="文章总数" value={data.total} unit="篇" />
                    <StatCard label="已发布" value={data.published} unit="篇" />
                    <StatCard label="草稿" value={data.draft} unit="篇" />
                    <StatCard label="分类" value={data.categories} unit="项" />
                    <StatCard label="媒体文件" value={data.media} unit="个" />
                </div>
                <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">发布率</span>
                        <span className="tabular-nums">{publishedPercent.toFixed(1)}%</span>
                    </div>
                    <Progress value={publishedPercent} />
                </div>
            </CardContent>
        </Card>
    )
}

export default ContentOverview
