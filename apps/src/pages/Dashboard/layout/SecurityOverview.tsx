/**
 * 安全与日志概览小部件：汇总操作日志、错误日志、登录记录与失败登录数。
 * 复用约定：数据由 useSecurityOverviewQuery 提供，本组件仅承载展示分支与错误态。
 * 关键约束：仅展示脱敏后的白名单 DTO 与计数，不暴露原始日志正文或用户凭证；失败不即时重试。
 */
'use client'

import type { WidgetProps } from '@apps/types/dashboard'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import { Alert } from '@packages/components/Alert'
import { Badge } from '@packages/components/Badge'
import type { ReactNode } from 'react'
import { useSecurityOverviewQuery } from '../hook/useSecurityOverviewQuery'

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
    const { data, isLoading, isError } = useSecurityOverviewQuery(widget.refreshInterval ?? 300)

    if (isError && data === undefined) {
        return <Alert title="安全概览加载失败，请检查日志服务或稍后重试" variant="destructive" />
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
