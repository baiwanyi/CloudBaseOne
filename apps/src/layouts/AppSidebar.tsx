/**
 * 后台侧边栏：从注册契约构建菜单，支持分组折叠、图标与权限过滤。
 * 复用约定：菜单数据来自 useAppRegister，权限键取自会话缓存；开合状态由 SidebarProvider 管理。
 * 关键约束：hidden 或 isMenu 为 false 的路由不进入菜单；无权限的菜单项直接隐藏。
 */
'use client'

import { ChevronDown, LayoutDashboard } from 'lucide-react'
import {
    useCallback,
    useMemo,
    useState,
    type ComponentProps,
    type ReactElement,
} from 'react'
import { NavLink, useLocation } from 'react-router'
import { getPermissionKeys } from '@apps/auth/session'
import { useAppRegister } from '@apps/register/context'
import { cn } from '@apps/utils'
import { Button } from '@components/ui/button'
import {
    Sidebar,
    SidebarContent,
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar,
} from '@components/ui/sidebar'
import { buildMenuSections, type MenuEntry } from './menu'

interface SidebarMenuItemLinkProps {
    item: MenuEntry
    isActive: boolean
}

function SidebarMenuItemLink({ item, isActive }: SidebarMenuItemLinkProps): ReactElement {
    return (
        <SidebarMenuItem>
            <SidebarMenuButton
                render={<NavLink to={item.path} />}
                tooltip={item.label}
                isActive={isActive}
                className={cn(
                    'h-9 p-3 rounded-full',
                    isActive &&
                        'bg-sidebar-primary! text-white! pointer-events-none',
                )}>
                {item.icon ?? <LayoutDashboard className="size-4" />}
                <span>{item.label}</span>
            </SidebarMenuButton>
        </SidebarMenuItem>
    )
}

interface SidebarGroupToggleProps {
    title: string
    isGroupCollapsed: boolean
    onToggle: () => void
}

function SidebarGroupToggle({
    title,
    isGroupCollapsed,
    onToggle,
}: SidebarGroupToggleProps): ReactElement {
    return (
        <SidebarGroupLabel
            render={<Button variant="ghost" onClick={onToggle} />}
            className="cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground rounded-full p-3 h-10">
            <span className="flex-1 text-left">{title}</span>
            <ChevronDown
                className={cn(
                    'size-4 transition-transform',
                    isGroupCollapsed && '-rotate-90',
                )}
            />
        </SidebarGroupLabel>
    )
}

export function AppSidebar({
    collapsible = 'icon',
    ...props
}: ComponentProps<typeof Sidebar>): ReactElement {
    const { pathname } = useLocation()
    const { state } = useSidebar()
    const isCollapsed = state === 'collapsed'
    const { routes, menuGroups } = useAppRegister()
    const sections = useMemo(
        () => buildMenuSections({ routes, menuGroups }),
        [routes, menuGroups],
    )
    const permissionKeys = useMemo(() => getPermissionKeys(), [])
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
        new Set(),
    )

    const toggleGroup = useCallback((title: string): void => {
        setCollapsedGroups((previous) => {
            const next = new Set(previous)
            if (next.has(title)) next.delete(title)
            else next.add(title)
            return next
        })
    }, [])

    const isItemActive = useCallback(
        (path: string): boolean =>
            path === '/'
                ? pathname === '/'
                : pathname.startsWith(path),
        [pathname],
    )

    return (
        <Sidebar collapsible={collapsible} {...props}>
            <SidebarHeader className="m-2">
                <LayoutDashboard className="size-7" />
                <span className="sr-only">Webian React One</span>
            </SidebarHeader>
            <SidebarContent>
                {sections.map((section) => {
                    const isGroupCollapsed = collapsedGroups.has(section.title)
                    const visibleItems = section.items.filter(
                        (item) =>
                            !item.permission ||
                            permissionKeys.includes(item.permission),
                    )
                    if (visibleItems.length === 0) return null
                    return (
                        <SidebarGroup key={section.key}>
                            {!isCollapsed && (
                                <SidebarGroupToggle
                                    title={section.title}
                                    isGroupCollapsed={isGroupCollapsed}
                                    onToggle={() => toggleGroup(section.title)}
                                />
                            )}
                            {!isGroupCollapsed && (
                                <SidebarGroupContent>
                                    <SidebarMenu className="gap-1">
                                        {visibleItems.map((item) => (
                                            <SidebarMenuItemLink
                                                key={item.path}
                                                item={item}
                                                isActive={isItemActive(item.path)}
                                            />
                                        ))}
                                    </SidebarMenu>
                                </SidebarGroupContent>
                            )}
                        </SidebarGroup>
                    )
                })}
            </SidebarContent>
        </Sidebar>
    )
}
