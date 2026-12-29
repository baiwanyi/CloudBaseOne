/**
 * 后台整体布局：侧边栏、顶栏与带独立滚动的内容区。
 * 复用约定：布局挂在受保护根路由，子路由经 Outlet 渲染；侧栏开合由 shadcn SidebarProvider 统一管理。
 * 关键约束：布局自身不请求业务数据，仅挂载后台审计巡检触发；空闲超时与 aria-hidden 焦点修复在此统一挂载。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import {
    useCallback,
    useEffect,
    useRef,
    type CSSProperties,
    type ReactElement,
} from 'react'
import { Outlet } from 'react-router'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { useIdleTimeout } from '@apps/pages/Auth/hook/useIdleTimeout'
import { systemService } from '@apps/services'
import { SidebarInset, SidebarProvider } from '@components/ui/sidebar'
import { PermissionCode } from '@packages/contracts'
import { AppHeader } from './AppHeader'
import { AppSidebar } from './AppSidebar'

export function AppLayout(): ReactElement {
    useIdleTimeout()
    useQuery({
        queryKey: ['system', 'audit', 'run'],
        queryFn: ({ signal }) => systemService.runAudit(signal),
        enabled: getPermissionKeys().includes(PermissionCode.SYSTEM_LOG),
        staleTime: 24 * 60 * 60 * 1000,
        retry: false,
    })
    const contentRef = useRef<HTMLDivElement>(null)

    const blurHiddenFocus = useCallback((): void => {
        const active = document.activeElement
        if (!active || active === document.body) return
        let element = active.parentElement
        while (element) {
            if (element.getAttribute('aria-hidden') === 'true') {
                ;(active as HTMLElement).blur()
                return
            }
            element = element.parentElement
        }
    }, [])

    useEffect(() => {
        const observer = new MutationObserver(blurHiddenFocus)
        observer.observe(document.body, {
            attributes: true,
            attributeFilter: ['aria-hidden'],
            subtree: true,
        })
        return () => observer.disconnect()
    }, [blurHiddenFocus])

    return (
        <SidebarProvider
            style={
                {
                    '--sidebar-width': 'calc(var(--spacing) * 64)',
                    '--header-height': 'calc(var(--spacing) * 12)',
                } as CSSProperties
            }>
            <AppSidebar className="group-data-[side=left]:border-0 group-data-[side=right]:border-0" />
            <SidebarInset
                id="app-scroll"
                className="text-sm bg-sidebar h-screen flex flex-col overflow-y-auto scrollbar-gutter-stable"
            >
                <div className="sticky top-0 z-50 shrink-0 -mb-6">
                    <AppHeader />
                    <div aria-hidden className="relative h-6">
                        <div className="pointer-events-none absolute left-2 top-0 size-[calc(var(--radius)*1.4)] overflow-hidden">
                            <div className="absolute left-0 top-0 size-[200%] rounded-full shadow-[0_0_0_9999px_var(--sidebar)]" />
                        </div>
                        <div className="pointer-events-none absolute right-2 top-0 size-[calc(var(--radius)*1.4)] overflow-hidden">
                            <div className="absolute -left-full top-0 size-[200%] rounded-full shadow-[0_0_0_9999px_var(--sidebar)]" />
                        </div>
                    </div>
                </div>
                <div className="bg-background flex flex-1 mx-2">
                    <div ref={contentRef} id="app-content" className="flex flex-1 flex-col p-6 relative">
                        <Outlet />
                    </div>
                </div>
            </SidebarInset>
        </SidebarProvider>
    )
}
