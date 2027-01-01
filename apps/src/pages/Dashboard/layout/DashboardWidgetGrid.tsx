/**
 * 仪表盘自适应网格布局：按窗口断点切换 1/2/4 列，并按小部件宽度裁剪各断点跨度。
 * 复用约定：接收经权限过滤的 widgets，纯展示不访问服务层与数据 Hook。
 * 关键约束：width 限定 1–4 列；中屏保持 2 列以避免 3 列与 1+1+2 宽度组合产生空列，超界时回退为 1 列。
 */
'use client'

import type { DashboardWidget } from '@apps/types/dashboard'
import { DashboardWidgetHost } from './DashboardWidgetHost'
import type { ReactElement } from 'react'

const SM_COLS: Record<number, string> = {
    1: 'sm:col-span-1',
    2: 'sm:col-span-2',
}

const XL_COLS: Record<number, string> = {
    1: 'xl:col-span-1',
    2: 'xl:col-span-2',
    3: 'xl:col-span-3',
    4: 'xl:col-span-4',
}

const getWidgetSpanClass = (width: number): string => {
    const clampedWidth = Math.min(Math.max(width, 1), 4)
    return [SM_COLS[Math.min(clampedWidth, 2)] ?? 'sm:col-span-1', XL_COLS[clampedWidth] ?? 'xl:col-span-1'].join(' ')
}

interface DashboardWidgetGridProps {
    widgets: readonly DashboardWidget[]
}

export const DashboardWidgetGrid = ({ widgets }: DashboardWidgetGridProps): ReactElement => (
    <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {widgets.map((widget) => (
            <div key={widget.id} className={getWidgetSpanClass(widget.width)}>
                <DashboardWidgetHost widget={widget} />
            </div>
        ))}
    </div>
)
