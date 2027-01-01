/**
 * 套餐用量小部件：展示 CloudBase 环境、套餐费用、云存储容量与资源点消耗明细。
 * 复用约定：数据与手动刷新冷却由 usePackageUsageQuery 提供，本组件仅承载展示与刷新入口。
 * 关键约束：管理 API 凭证缺失时后端返回 isLive=false 的降级快照，前端据此提示暂不可用；手动刷新失败时允许立即重试。
 */
'use client'

import { IconRefresh } from '@tabler/icons-react'
import { useTranslation } from '@apps/hooks'
import type { WidgetProps } from '@apps/types/dashboard'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Progress } from '@components/ui/progress'
import { Separator } from '@components/ui/separator'
import { Skeleton } from '@components/ui/skeleton'
import { Alert } from '@packages/components/Alert'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import type { ReactNode } from 'react'
import { usePackageUsageQuery } from '../hook/usePackageUsageQuery'

function formatDateOnly(raw: string): string {
    return raw.slice(0, 10)
}

function formatYuan(value: number): string {
    return `¥${value.toFixed(2)}`
}

function formatStorage(usedMB: number | null, unavailableLabel: string): string {
    if (usedMB === null) return unavailableLabel
    if (usedMB < 1024) return `${usedMB.toFixed(1)} MB`
    return `${(usedMB / 1024).toFixed(2)} GB`
}

export const PackageUsage = ({ widget }: WidgetProps): ReactNode => {
    const { t } = useTranslation()
    const { data, isLoading, isError, isRefetching, cooldownLeft, handleRefresh } = usePackageUsageQuery(
        widget.refreshInterval ?? 900,
    )

    if (isError && data === undefined) {
        return (
            <Alert
                title={t('dashboard.package.loadFailed')}
                variant="destructive"
                callback={handleRefresh}
                actionText={t('dashboard.retry')}
                actionStatus="outline"
            />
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
                <CardTitle>{t('dashboard.widget.package')}</CardTitle>
                <CardDescription>{t('dashboard.package.description')}</CardDescription>
                <CardAction>
                    <Button
                        variant="outline"
                        size="sm"
                        isLoading={isRefetching}
                        disabled={cooldownLeft > 0}
                        onClick={handleRefresh}
                    >
                        <IconRefresh className="size-4" />
                        {cooldownLeft > 0
                            ? `${cooldownLeft}s`
                            : isRefetching
                              ? t('dashboard.package.refreshing')
                              : t('common.refresh')}
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
                {!data.isLive && <Alert title={t('dashboard.package.billingUnavailable')} />}

                <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('dashboard.package.environment')}</span>
                    <span className="flex items-center gap-2">
                        <span>{data.env.alias || data.env.maskedEnvId}</span>
                        {data.env.packageName && <Badge variant="secondary">{data.env.packageName}</Badge>}
                    </span>
                </div>
                <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('dashboard.package.regionStatus')}</span>
                    <span>
                        {data.env.region || '—'}
                        {data.env.status ? ` · ${data.env.status}` : ''}
                    </span>
                </div>
                <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('dashboard.package.fixedFee')}</span>
                    <strong>{formatYuan(data.billing.packageFee)}</strong>
                </div>
                <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('dashboard.package.storageUsed')}</span>
                    <strong>{formatStorage(data.storage.usedMB, t('dashboard.package.unavailable'))}</strong>
                </div>
                {data.billing.expireTime && (
                    <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">{t('dashboard.package.expiresAt')}</span>
                        <span className="flex items-center gap-2">
                            {formatDateOnly(data.billing.expireTime)}
                            {data.billing.isAutoRenew && (
                                <Badge variant="secondary">{t('dashboard.package.autoRenew')}</Badge>
                            )}
                        </span>
                    </div>
                )}

                <div className="flex flex-col gap-2">
                    <Separator />
                    <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">{t('dashboard.package.credits')}</span>
                        <span>
                            {data.credits.packageUsed.toLocaleString()} / {data.credits.quota.toLocaleString()}{' '}
                            <span className="text-muted-foreground">{t('dashboard.package.creditUnit')}</span>
                        </span>
                    </div>
                    <Progress value={creditsPercent} />
                    <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">
                            {data.credits.isOverQuota
                                ? t('dashboard.package.overQuota')
                                : t('dashboard.package.remaining')}
                        </span>
                        <Badge variant={data.credits.isOverQuota ? 'destructive' : 'secondary'}>
                            {Math.abs(data.credits.remaining).toLocaleString()}
                        </Badge>
                    </div>
                    {data.credits.overage > 0 && (
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span>{t('dashboard.package.overage')}</span>
                            <span>{data.credits.overage.toLocaleString()}</span>
                        </div>
                    )}
                    {data.credits.historyUsed > 0 && (
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span>{t('dashboard.package.totalUsed')}</span>
                            <span>{data.credits.historyUsed.toLocaleString()}</span>
                        </div>
                    )}
                </div>

                {data.credits.modules.length > 0 && (
                    <div className="flex flex-col gap-2">
                        <Separator />
                        <span className="font-medium">{t('dashboard.package.moduleCredits')}</span>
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
                                        <span className="text-xs font-normal text-muted-foreground">
                                            {t('dashboard.package.creditUnit')}
                                        </span>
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
