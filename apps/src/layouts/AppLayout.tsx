/**
 * 后台整体布局：侧边栏、顶栏与路由内容出口。
 * 复用约定：布局挂在受保护根路由，子路由通过 Outlet 渲染。
 * 关键约束：布局自身不请求业务数据，会话探测由路由 loader 完成。
 */
'use client'

import { Outlet } from 'react-router'
import { AppHeader } from './AppHeader'
import { AppSidebar } from './AppSidebar'
import type { ReactElement } from 'react'

export function AppLayout(): ReactElement {
    return (
        <div className="flex min-h-screen bg-background text-foreground">
            <AppSidebar />
            <div className="flex min-w-0 flex-1 flex-col">
                <AppHeader />
                <div className="flex-1 p-6">
                    <Outlet />
                </div>
            </div>
        </div>
    )
}
