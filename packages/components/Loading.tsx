/**
 * 全局加载占位：用于路由 Suspense 与 data router 的 HydrateFallback。
 * 复用约定：复用 shadcn Spinner，居中显示在内容区；不持有任何业务状态。
 * 关键约束：仅作展示，不发起请求、不读取会话。
 */
'use client'

import { Spinner } from '@components/ui/spinner'
import type { ReactElement } from 'react'

export function Loading(): ReactElement {
    return (
        <div className="flex min-h-40 flex-1 items-center justify-center text-muted-foreground">
            <Spinner className="size-6" />
            <span className="sr-only">加载中</span>
        </div>
    )
}
