/**
 * 安全与日志概览小部件：汇总操作日志、错误日志、登录记录与活跃登录告警。
 * 复用约定：复用 systemService 与 loginLogService 现有只读端点，由 TanStack Query 并行聚合与缓存。
 * 关键约束：仅展示脱敏后的白名单 DTO 与计数，不暴露原始日志正文或用户凭证；失败不即时重试。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { loginLogService, systemService } from '@apps/services'
import { Alert, AlertDescription } from '@components/ui/alert'
import { Badge } from '@components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import type { ReactNode } from 'react'

const SECURITY_POLL_INTERVAL = 300_000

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

export const SecurityOverview = (): ReactNode => {
    const { data, isLoading, isError } = useQuery({
        queryKey: ['dashboard', 'security-overview'],
        queryFn: async () => {
            const [operations, errors, logins, alerts] = await Promise.all([
                systemService.list({ pageSize: 1 }),
                systemService.list({ type: 'error', pageSize: 1 }),
                loginLogService.list({ pageSize: 1 }),
                loginLogService.alerts(),
            ])
            return {
                operations: operations.total,
                errors: errors.total,
                logins: logins.total,
                alerts: alerts.list,
            }
        },
        refetchInterval: SECURITY_POLL_INTERVAL,
        staleTime: 60_000,
        retry: 0,
    })

    if (isLoading || !data) return <Skeleton className="h-32 w-full" />

    if (isError) {
        return (
            <Alert variant="destructive">
                <AlertDescription>安全概览加载失败，请检查日志服务或稍后重试</AlertDescription>
            </Alert>
        )
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>安全与日志概览</CardTitle>
                <CardDescription>操作审计、错误日志与活跃登录告警</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <StatCard label="操作日志" value={data.operations} />
                    <StatCard label="错误日志" value={data.errors} highlight={data.errors > 0} />
                    <StatCard label="登录记录" value={data.logins} />
                    <StatCard label="活跃告警" value={data.alerts.length} highlight={data.alerts.length > 0} />
                </div>

                <div className="space-y-2">
                    <span className="text-muted-foreground">活跃登录告警（最近 {data.alerts.length} 条）</span>
                    {data.alerts.length === 0 ? (
                        <p className="py-4 text-center text-sm text-muted-foreground">暂无活跃告警</p>
                    ) : (
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                            {data.alerts.slice(0, 6).map((alert, index) => (
                                <div
                                    key={`${alert.type}-${alert.value}-${alert.createdAt}-${index}`}
                                    className="flex items-center justify-between gap-2 rounded-md border bg-muted/50 px-3 py-2"
                                >
                                    <div className="min-w-0">
                                        <div className="truncate font-medium">{alert.value}</div>
                                        <div className="truncate text-xs text-muted-foreground">{alert.reason}</div>
                                    </div>
                                    <span className="text-xs text-muted-foreground whitespace-nowrap">
                                        {alert.createdAt.slice(0, 16).replace('T', ' ')}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </CardContent>
        </Card>
    )
}

export default SecurityOverview
