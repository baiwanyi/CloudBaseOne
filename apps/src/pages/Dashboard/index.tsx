/**
 * 仪表盘首页：以四列网格懒加载展示内置 CloudBase 小部件与扩展模块注册的小部件。
 * 复用约定：小部件契约取自 @apps/types/dashboard，扩展注册内容来自 useAppRegister，页面壳由 AppPage 统一提供。
 * 关键约束：内置与扩展小部件按 id 去重、按会话权限过滤；lazy() 仅在组件挂载时创建一次，避免渲染期反复创建组件。
 */
'use client'

import { Suspense, lazy, useMemo, useState } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { AppContent, AppDescription, AppHeader, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { useAppRegister } from '@apps/register/context'
import type { DashboardWidget } from '@apps/types/dashboard'
import { WidgetCard } from './WidgetCard'
import { builtinWidgets } from './widgets'
import type { ComponentType, ReactElement } from 'react'

interface LazyWidgetProps {
    widget: DashboardWidget
}

function LazyWidget({ widget }: LazyWidgetProps): ReactElement {
    const [LazyComponent] = useState(() => lazy(widget.component as () => Promise<{ default: ComponentType }>))
    return (
        <Suspense
            fallback={
                <WidgetCard title={widget.title} isLoading>
                    {null}
                </WidgetCard>
            }
        >
            <LazyComponent />
        </Suspense>
    )
}

const GRID_COLS: Record<number, string> = {
    1: 'md:col-span-1',
    2: 'md:col-span-2',
    3: 'md:col-span-3',
    4: 'md:col-span-4',
}

export default function DashboardPage(): ReactElement {
    const { widgets } = useAppRegister()
    const permissionKeys = useMemo(() => getPermissionKeys(), [])
    const allWidgets = useMemo(() => {
        const seen = new Set(builtinWidgets.map((widget) => widget.id))
        return [...builtinWidgets, ...widgets.filter((widget) => !seen.has(widget.id))].filter(
            (widget) => widget.permission === undefined || permissionKeys.includes(widget.permission),
        )
    }, [widgets, permissionKeys])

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
                            <LazyWidget widget={widget} />
                        </div>
                    ))}
                </div>
            </AppContent>
        </AppPage>
    )
}
