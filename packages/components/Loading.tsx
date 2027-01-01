/**
 * 通用加载占位：用于路由 Suspense、data router 的 HydrateFallback 与弹窗等局部区域的加载态。
 * 复用约定：复用 shadcn Spinner，按主题色居中显示，不持有任何业务状态；
 * 默认占满视口高度，局部场景经 className 覆盖高度等外观。
 * 关键约束：仅作展示，不发起请求、不读取会话。
 */
'use client'

import { cn } from 'cn'
import { Spinner } from '@components/ui/spinner'
import type { ReactElement } from 'react'

export interface LoadingProps {
    /** 覆盖高度等外观：由 cn 合并，排在默认 min-h-screen 之后 */
    className?: string
}

export function Loading({ className }: LoadingProps): ReactElement {
    return (
        <div className={cn('flex min-h-screen flex-1 items-center justify-center text-primary', className)}>
            <Spinner className="size-10" />
            <span className="sr-only">加载中</span>
        </div>
    )
}
