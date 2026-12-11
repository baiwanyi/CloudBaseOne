/**
 * 后台顶栏：展示当前模块标识。
 * 复用约定：当前阶段不接入认证，顶栏不读取任何用户状态。
 * 关键约束：不调用后端接口，避免本地无服务时产生请求错误。
 */
'use client'

import type { ReactElement } from 'react'

export function AppHeader(): ReactElement {
    return (
        <header className="flex h-14 items-center justify-between border-b border-border px-6">
            <div className="text-sm text-muted-foreground">管理后台</div>
            <div className="text-sm text-muted-foreground">本地模式</div>
        </header>
    )
}
