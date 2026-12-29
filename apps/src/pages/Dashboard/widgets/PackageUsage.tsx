/**
 * 套餐用量小部件：展示 CloudBase 环境、套餐费用、云存储容量与资源点消耗明细。
 * 复用约定：数据经 dashboardService 由 TanStack Query 每 15 分钟轮询，DTO 取自 @packages/contracts。
 * 关键约束：管理 API 凭证缺失时后端返回 isLive=false 的降级快照，前端据此提示暂不可用；手动刷新以 force=1 绕过上游缓存，失败时允许立即重试。
 */
'use client'

import { IconLoader2, IconRefresh } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { dashboardService } from '@apps/services'
import type { WidgetProps } from '@apps/types/dashboard'
import { Alert, AlertDescription } from '@components/ui/alert'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Progress } from '@components/ui/progress'
import { Separator } from '@components/ui/separator'
import { Skeleton } from '@components/ui/skeleton'

const REFRESH_COOLDOWN_MS = 30_000

function formatDateOnly(raw: string): string {
    return raw.slice(0, 10)
}

function formatYuan(value: number): string {
    return `¥${value.toFixed(2)}`
}

function formatStorage(usedMB: number | null): string {
    if (usedMB === null) return '暂不可用'
    if (usedMB < 1024) return `${usedMB.toFixed(1)} MB`
    return `${(usedMB / 1024).toFixed(2)} GB`
}

export const PackageUsage = ({ widget }: WidgetProps): React.ReactNode => {
    const forceNextRef = useRef(false)
    const { data, isLoading, isError, isRefetching, refetch } = useQuery({
        queryKey: ['cloudbase-info', 'current'],
        queryFn: ({ signal }) => {
            const shouldForce = forceNextRef.current
            forceNextRef.current = false
            return dashboardService.packageUsage(shouldForce, signal)
        },
        refetchInterval: (widget.refreshInterval ?? 900) * 1000,
    })

    const [lastRefreshAt, setLastRefreshAt] = useState(0)
    const [cooldownLeft, setCooldownLeft] = useState(0)

    useEffect(() => {
        if (lastRefreshAt === 0) return
        const intervalId = setInterval(() => {
            const left = Math.max(0, Math.ceil((REFRESH_COOLDOWN_MS - (Date.now() - lastRefreshAt)) / 1000))
            setCooldownLeft(left)
            if (left <= 0) clearInterval(intervalId)
        }, 1000)
        return () => clearInterval(intervalId)
    }, [lastRefreshAt])

    const handleRefresh = (): void => {
        const elapsed = Date.now() - lastRefreshAt
        if (lastRefreshAt !== 0 && !isError && elapsed < REFRESH_COOLDOWN_MS) return
        setLastRefreshAt(Date.now())
        setCooldownLeft(Math.ceil(REFRESH_COOLDOWN_MS / 1000))
        forceNextRef.current = true
        void refetch()
    }

    if (isError && data === undefined) {
        return (
            <Alert variant="destructive">
                <AlertDescription className="flex items-center justify-between gap-2">
                    <span>套餐用量加载失败，请稍后重试</span>
                    <Button variant="outline" size="sm" onClick={handleRefresh} disabled={isRefetching}>
                        重试
                    </Button>
                </AlertDescription>
            </Alert>
        )
    }

    if (isLoading || !data) {
        return <Skeleton className="h-32 w-full" />
    }

    const creditsPercent =
        data.credits.quota > 0 ? Math.min((data.credits.packageUsed / data.credits.quota) * 100, 100) : 0

    return (
        <Card>
            <CardHeader>
                <CardTitle>套餐用量</CardTitle>
                <CardDescription>CloudBase 环境与资源点用量</CardDescription>
                <CardAction>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleRefresh}
                        disabled={cooldownLeft > 0 || isRefetching}
                    >
                        {isRefetching ? <IconLoader2 className="size-4 animate-spin" /> : <IconRefresh className="size-4" />}
                        {cooldownLeft > 0 ? `${cooldownLeft}s` : isRefetching ? '刷新中' : '刷新'}
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
                {!data.isLive && (
                    <Alert>
                        <AlertDescription>费用数据暂不可用（管理 API 未配置），显示为 0</AlertDescription>
                    </Alert>
                )}

                <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">环境</span>
                    <span className="flex items-center gap-2">
                        <span>{data.env.alias || data.env.maskedEnvId}</span>
                        {data.env.packageName && <Badge variant="secondary">{data.env.packageName}</Badge>}
                    </span>
                </div>
                <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">地域 / 状态</span>
                    <span>
                        {data.env.region || '—'}
                        {data.env.status ? ` · ${data.env.status}` : ''}
                    </span>
                </div>
                <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">套餐固定费</span>
                    <strong>{formatYuan(data.billing.packageFee)}</strong>
                </div>
                <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">云存储已用</span>
                    <strong>{formatStorage(data.storage.usedMB)}</strong>
                </div>
                {data.billing.expireTime && (
                    <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">套餐有效期至</span>
                        <span className="flex items-center gap-2">
                            {formatDateOnly(data.billing.expireTime)}
                            {data.billing.isAutoRenew && <Badge variant="secondary">自动续费</Badge>}
                        </span>
                    </div>
                )}

                <div className="flex flex-col gap-2">
                    <Separator />
                    <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">套餐资源点</span>
                        <span>
                            {data.credits.packageUsed.toLocaleString()} / {data.credits.quota.toLocaleString()}{' '}
                            <span className="text-muted-foreground">点</span>
                        </span>
                    </div>
                    <Progress value={creditsPercent} />
                    <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">
                            {data.credits.isOverQuota ? '套餐已超用' : '套餐内剩余'}
                        </span>
                        <Badge variant={data.credits.isOverQuota ? 'destructive' : 'secondary'}>
                            {Math.abs(data.credits.remaining).toLocaleString()}
                        </Badge>
                    </div>
                    {data.credits.overage > 0 && (
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span>按量超用</span>
                            <span>{data.credits.overage.toLocaleString()}</span>
                        </div>
                    )}
                    {data.credits.historyUsed > 0 && (
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span>历史累计消耗</span>
                            <span>{data.credits.historyUsed.toLocaleString()}</span>
                        </div>
                    )}
                </div>

                {data.credits.modules.length > 0 && (
                    <div className="flex flex-col gap-2">
                        <Separator />
                        <span className="font-medium">各模块资源点消耗</span>
                        <div className="grid grid-cols-2 gap-2">
                            {data.credits.modules.map((module) => (
                                <div
                                    key={module.module}
                                    className="flex items-center justify-between gap-2 rounded-md border bg-muted/50 px-3 py-2"
                                >
                                    <span className="truncate text-sm text-muted-foreground" title={module.label}>
                                        {module.label}
                                    </span>
                                    <span className="text-sm font-medium whitespace-nowrap">
                                        {module.credits.toLocaleString()}{' '}
                                        <span className="text-xs font-normal text-muted-foreground">点</span>
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </CardContent>
        </Card>
    )
}

export default PackageUsage
