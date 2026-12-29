/**
 * 安全与日志概览小部件：汇总操作日志、错误日志、登录记录与失败登录数。
 * 复用约定：复用 systemService 与 loginLogService 只读端点，由 TanStack Query 并行聚合与缓存。
 * 关键约束：仅展示脱敏后的白名单 DTO 与计数，不暴露原始日志正文或用户凭证；失败不即时重试。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { loginLogService, systemService } from '@apps/services'
import type { WidgetProps } from '@apps/types/dashboard'
import { Alert, AlertDescription } from '@components/ui/alert'
import { Badge } from '@components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import type { ReactNode } from 'react'

function StatCard({
    label,
    value,
    highlight = false,
}: {
    label: string
    value: number
    highlight?: boolean
}): ReactNode {
    return (
        <Card size="sm">
            <CardContent className="flex flex-col gap-1">
                <CardDescription>{label}</CardDescription>
                <CardTitle className="text-2xl tabular-nums">
                    {highlight ? <Badge variant="destructive">{value.toLocaleString()}</Badge> : value.toLocaleString()}
                </CardTitle>
            </CardContent>
        </Card>
    )
}

export const SecurityOverview = ({ widget }: WidgetProps): ReactNode => {
    const { data, isLoading, isError } = useQuery({
        queryKey: ['dashboard', 'security-overview'],
        queryFn: async ({ signal }) => {
            const [operations, errors, logins, failedLogins] = await Promise.all([
                systemService.list({ pageSize: 1 }, signal),
                systemService.list({ type: 'error', pageSize: 1 }, signal),
                loginLogService.list({ pageSize: 1 }, signal),
                loginLogService.list({ status: 'FAILED', pageSize: 1 }, signal),
            ])
            return {
                operations: operations.total,
                errors: errors.total,
                logins: logins.total,
                failedLogins: failedLogins.total,
            }
        },
        refetchInterval: (widget.refreshInterval ?? 300) * 1000,
        staleTime: 60_000,
        retry: 0,
    })

    if (isError && data === undefined) {
        return (
            <Alert variant="destructive">
                <AlertDescription>安全概览加载失败，请检查日志服务或稍后重试</AlertDescription>
            </Alert>
        )
    }

    if (isLoading || !data) return <Skeleton className="h-32 w-full" />

    return (
        <Card>
            <CardHeader>
                <CardTitle>安全与日志概览</CardTitle>
                <CardDescription>操作审计、错误日志与登录失败统计</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <StatCard label="操作日志" value={data.operations} />
                    <StatCard label="错误日志" value={data.errors} highlight={data.errors > 0} />
                    <StatCard label="登录记录" value={data.logins} />
                    <StatCard label="失败登录" value={data.failedLogins} highlight={data.failedLogins > 0} />
                </div>
            </CardContent>
        </Card>
    )
}

export default SecurityOverview
