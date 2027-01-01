/**
 * 网关监控独立页面：编排状态分支、页头刷新与网关指标、网络状态两张卡片。
 * 复用约定：数据由 useMonitorSnapshot 提供，指标展示与网络探测由 layout 子组件承载，页面壳复用 AppPage。
 * 关键约束：仅「系统」分组且具备 system:log 权限的会话可访问；刷新失败但已有快照时保留旧数据并给出提示。
 */
'use client'

import { IconRefresh } from '@tabler/icons-react'
import { lazy, Suspense, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Skeleton } from '@components/ui/skeleton'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { useMonitorSnapshot } from './hook/useMonitorSnapshot'
import { GatewayMetricsPanel } from './layout/GatewayMetricsPanel'

const NetworkStatusCard = lazy(() =>
    import('./layout/NetworkStatusCard').then((mod) => ({ default: mod.NetworkStatusCard })),
)

export default function GatewayMonitorPage(): ReactElement {
    const { t } = useTranslation()
    const { data: metrics, isLoading, isError, isRefetching, refetch } = useMonitorSnapshot()

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('monitor.title')}</AppTitle>
                <AppAction>
                    <Button
                        variant="outline"
                        isLoading={isRefetching}
                        tooltip={isRefetching ? t('dashboard.package.refreshing') : t('common.refresh')}
                        onClick={() => void refetch()}
                    >
                        <IconRefresh className="size-4" />
                    </Button>
                </AppAction>
                <AppDescription>{t('monitor.description')}</AppDescription>
                {isError && metrics !== undefined && (
                    <AppMessage title={t('monitor.toast.refreshStale')} variant="destructive" />
                )}
            </AppHeader>
            <AppContent className="gap-4">
                <Suspense fallback={<Skeleton className="h-56 w-full" />}>
                    <NetworkStatusCard />
                </Suspense>
                {isError && metrics === undefined ? (
                    <Alert title={t('monitor.loadFailed')} variant="destructive" />
                ) : isLoading || !metrics ? (
                    <div className="space-y-4">
                        <Skeleton className="h-24 w-full" />
                        <Skeleton className="h-40 w-full" />
                    </div>
                ) : (
                    <GatewayMetricsPanel metrics={metrics} />
                )}
            </AppContent>
        </AppPage>
    )
}
