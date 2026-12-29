/**
 * 仪表盘首页：以四列网格懒加载展示内置 CloudBase 小部件与扩展模块注册的小部件。
 * 复用约定：小部件契约取自 @apps/types/dashboard，扩展注册内容来自 useAppRegister，页面壳由 AppPage 统一提供。
 * 关键约束：小部件 id 冲突在启动期抛错、按当前会话权限过滤；错误由局部边界隔离，重试时重建懒加载组件，加载占位统一为骨架屏。
 */
'use client'

import { Suspense, lazy, useCallback, useMemo, useState } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { AppContent, AppDescription, AppHeader, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { useAppRegister } from '@apps/register/context'
import type { DashboardWidget } from '@apps/types/dashboard'
import { Skeleton } from '@components/ui/skeleton'
import { WidgetErrorBoundary } from './WidgetErrorBoundary'
import { builtinWidgets } from './widgets'
import type { ReactElement } from 'react'

interface LazyWidgetProps {
    widget: DashboardWidget
    onRetry: () => void
}

function LazyWidget({ widget, onRetry }: LazyWidgetProps): ReactElement {
    const [LazyComponent] = useState(() => lazy(widget.component))
    const size = useMemo(() => ({ width: widget.width, height: widget.height }), [widget.width, widget.height])

    return (
        <WidgetErrorBoundary title={widget.title} onRetry={onRetry}>
            <Suspense fallback={<Skeleton className="h-32 w-full" />}>
                <LazyComponent widget={widget} size={size} />
            </Suspense>
        </WidgetErrorBoundary>
    )
}

interface WidgetHostProps {
    widget: DashboardWidget
}

function WidgetHost({ widget }: WidgetHostProps): ReactElement {
    const [retryKey, setRetryKey] = useState(0)
    const handleRetry = useCallback((): void => {
        setRetryKey((key) => key + 1)
    }, [])

    return <LazyWidget key={retryKey} widget={widget} onRetry={handleRetry} />
}

const GRID_COLS: Record<number, string> = {
    1: 'md:col-span-1',
    2: 'md:col-span-2',
    3: 'md:col-span-3',
    4: 'md:col-span-4',
}

export default function DashboardPage(): ReactElement {
    const { widgets } = useAppRegister()
    const permissionKeys = getPermissionKeys()
    const allWidgets = [...builtinWidgets, ...widgets].filter(
        (widget) => widget.permission === undefined || permissionKeys.includes(widget.permission),
    )

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>仪表盘</AppTitle>
                <AppDescription>运营数据总览</AppDescription>
            </AppHeader>
            <AppContent>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                    {allWidgets.map((widget) => (
                        <div key={widget.id} className={GRID_COLS[widget.width] ?? 'md:col-span-1'}>
                            <WidgetHost widget={widget} />
                        </div>
                    ))}
                </div>
            </AppContent>
        </AppPage>
    )
}
