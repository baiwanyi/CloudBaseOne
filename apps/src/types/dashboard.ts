/**
 * 仪表盘小部件契约，定义注册所需的标识、尺寸、刷新周期与懒加载组件。
 * 复用约定：组件统一以动态 import 形式提供并接收 WidgetProps，由注册中心按 id 校验唯一性。
 * 关键约束：id 必须全局唯一，width 与 height 限定在四列网格范围内，refreshInterval 以秒为单位。
 */
'use client'

import type { ComponentType } from 'react'

export interface DashboardWidget {
    id: string
    title: string
    component: () => Promise<{ default: ComponentType<WidgetProps> }>
    width: 1 | 2 | 3 | 4
    height: 1 | 2 | 3
    defaultPosition?: { x: number; y: number }
    refreshInterval?: number
    permission?: string
    category?: 'stats' | 'chart' | 'list' | 'custom'
}

export interface WidgetProps {
    widget: DashboardWidget
    size: { width: number; height: number }
    options?: Record<string, unknown>
}
