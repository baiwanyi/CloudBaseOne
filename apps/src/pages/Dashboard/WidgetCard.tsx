/**
 * 仪表盘小部件卡片壳：统一标题、边框与加载占位。
 * 复用约定：类名合并复用 cn，加载态图标复用 lucide-react 的 Loader2。
 * 关键约束：仅负责展示外壳，不发起数据请求；懒加载组件挂载前由外层提供加载占位。
 */
'use client'

import { cn } from 'cn'
import { Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'

interface WidgetCardProps {
    title: string
    children?: ReactNode
    isLoading?: boolean
    className?: string
}

export const WidgetCard = ({ title, children, isLoading, className }: WidgetCardProps): ReactNode => (
    <div className={cn('rounded-lg border bg-card p-4 shadow-sm', className)}>
        <h3 className="mb-3 text-sm font-medium text-card-foreground">{title}</h3>
        {isLoading ? (
            <div className="flex items-center justify-center py-8">
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
        ) : (
            children
        )}
    </div>
)
