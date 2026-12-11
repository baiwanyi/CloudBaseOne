/**
 * 后台侧边栏：从注册契约构建菜单并渲染导航项。
 * 复用约定：菜单数据来自 useAppRegister，当前阶段不按权限过滤。
 * 关键约束：hidden 或 isMenu 为 false 的路由不进入菜单。
 */
'use client'

import { NavLink } from 'react-router'
import { useAppRegister } from '@apps/register/context'
import { buildMenuSections } from './menu'
import type { ReactElement } from 'react'

export function AppSidebar(): ReactElement {
    const { routes, menuGroups } = useAppRegister()
    const sections = buildMenuSections({ routes, menuGroups })

    return (
        <aside className="w-56 shrink-0 border-r border-border bg-card">
            <div className="px-4 py-5 text-lg font-semibold">Webian React One</div>
            <nav className="flex flex-col gap-4 px-2">
                {sections.map((section) => (
                    <div key={section.key}>
                        <div className="px-2 pb-1 text-xs text-muted-foreground">
                            {section.title}
                        </div>
                        <div className="flex flex-col gap-1">
                            {section.items.map((item) => (
                                <NavLink
                                    key={item.path}
                                    to={item.path}
                                    className={({ isActive }) =>
                                        `rounded-md px-2 py-1.5 text-sm ${
                                            isActive
                                                ? 'bg-primary text-primary-foreground'
                                                : 'hover:bg-accent'
                                        }`
                                    }>
                                    {item.label}
                                </NavLink>
                            ))}
                        </div>
                    </div>
                ))}
            </nav>
        </aside>
    )
}
