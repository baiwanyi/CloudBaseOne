/**
 * 仪表盘小部件宿主：懒加载小部件、隔离渲染异常并在重试时重建动态组件。
 * 复用约定：接收 DashboardWidget 描述，复用 WidgetErrorBoundary 与 Skeleton 展示错误与加载占位。
 * 关键约束：重试须通过 key 重建 lazy 组件以重新触发动态导入；错误边界仅隔离单个小部件，不影响整页。
 */
'use client'

import { Suspense, lazy, useCallback, useMemo, useState, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import type { DashboardWidget } from '@apps/types/dashboard'
import { Skeleton } from '@components/ui/skeleton'
import { WidgetErrorBoundary } from './WidgetErrorBoundary'

interface LazyWidgetProps {
    widget: DashboardWidget
    onRetry: () => void
}

function LazyWidget({ widget, onRetry }: LazyWidgetProps): ReactElement {
    const { t } = useTranslation()
    const [LazyComponent] = useState(() => lazy(widget.component))
    const size = useMemo(() => ({ width: widget.width, height: widget.height }), [widget.width, widget.height])

    return (
        <WidgetErrorBoundary
            title={t(widget.title)}
            errorTitle={t('dashboard.widget.loadFailed', { name: t(widget.title) })}
            retryLabel={t('dashboard.retry')}
            onRetry={onRetry}
        >
            <Suspense fallback={<Skeleton className="h-32 w-full" />}>
                <LazyComponent widget={widget} size={size} />
            </Suspense>
        </WidgetErrorBoundary>
    )
}

interface DashboardWidgetHostProps {
    widget: DashboardWidget
}

export const DashboardWidgetHost = ({ widget }: DashboardWidgetHostProps): ReactElement => {
    const [retryKey, setRetryKey] = useState(0)
    const handleRetry = useCallback((): void => {
        setRetryKey((key) => key + 1)
    }, [])

    return <LazyWidget key={retryKey} widget={widget} onRetry={handleRetry} />
}
