/**
 * 后台侧边栏：从数据库菜单构建分组导航，支持折叠、权限过滤与菜单显示开关。
 * 复用约定：导航数据来自 usePublicMenus，显示开关由 useMenuVisibility 管理；权限键取自会话缓存，开合由 SidebarProvider 管理。
 * 关键约束：无权限码的菜单项对所有会话可见；菜单显示开关仅向具备 content:update 权限的会话展示。
 */
'use client'

import { IconActivity, IconChevronDown, IconDatabase, IconFile, IconFileText, IconWorld, IconPhoto, IconLayoutDashboard, IconListTree, IconFileDescription, IconSettings, IconShieldCheck, IconTag, IconUsers, IconAdjustments, IconBasket, IconBuildingWarehouse, IconCategory, IconCreditCard, IconCreditCardRefund, IconFileCheck, IconHistory, IconPackage, IconReceiptRefund, IconShoppingCart, IconTemplate, IconTrademark, IconUsersGroup, type TablerIcon } from '@tabler/icons-react'
import { cn } from 'cn'
import {
    useCallback,
    useMemo,
    useState,
    type ComponentProps,
    type ReactElement,
} from 'react'
import { NavLink, useLocation } from 'react-router'
import { MenuVisibilityControl } from '@apps/blocks/MenuVisibilityControl'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { usePublicMenus } from '@apps/hooks'
import { useMenuVisibility } from '@apps/hooks/useMenuVisibility'
import { buildMenuSections, type MenuEntry } from '@apps/utils'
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
import { Button } from '@packages/components/Button'
import { PermissionCode } from '@packages/contracts'

const MENU_ICONS: Readonly<Record<string, TablerIcon>> = {
    Activity: IconActivity,
    Adjustments: IconAdjustments,
    Basket: IconBasket,
    Category: IconCategory,
    CreditCard: IconCreditCard,
    CreditCardRefund: IconCreditCardRefund,
    Database: IconDatabase,
    File: IconFile,
    FileCheck: IconFileCheck,
    FileText: IconFileText,
    Globe: IconWorld,
    History: IconHistory,
    Image: IconPhoto,
    LayoutDashboard: IconLayoutDashboard,
    ListTree: IconListTree,
    Package: IconPackage,
    ReceiptRefund: IconReceiptRefund,
    ScrollText: IconFileDescription,
    Settings: IconSettings,
    ShieldCheck: IconShieldCheck,
    ShoppingCart: IconShoppingCart,
    Tag: IconTag,
    Template: IconTemplate,
    Trademark: IconTrademark,
    Users: IconUsers,
    UsersGroup: IconUsersGroup,
    Warehouse: IconBuildingWarehouse,
}

interface SidebarMenuItemLinkProps {
    item: MenuEntry
    isActive: boolean
}

function SidebarMenuItemLink({ item, isActive }: SidebarMenuItemLinkProps): ReactElement {
    const Icon = MENU_ICONS[item.icon] ?? IconLayoutDashboard
    return (
        <SidebarMenuItem>
            <SidebarMenuButton
                render={<NavLink to={item.path} />}
                tooltip={item.label}
                isActive={isActive}
                className={cn(
                    'h-9 p-3 rounded-full text-sidebar-foreground/60',
                    isActive &&
                        'bg-sidebar-primary! text-white! pointer-events-none',
                )}>
                <Icon className="size-4" />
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
            <IconChevronDown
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
    const { items: menuItems } = usePublicMenus()
    const permissionKeys = useMemo(() => getPermissionKeys(), [])
    const canManageMenus = permissionKeys.includes(PermissionCode.CONTENT_UPDATE)
    const visibility = useMenuVisibility(canManageMenus)
    const sections = useMemo(
        () => buildMenuSections(menuItems),
        [menuItems],
    )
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
            <SidebarHeader
                className={cn(
                    'm-2',
                    isCollapsed ? 'flex flex-col items-center gap-2' : 'flex flex-row items-center justify-between gap-2',
                )}>
                <IconLayoutDashboard className="size-7 text-sidebar-foreground/80" />
                <span className="sr-only">CloudbaseOne</span>
                {canManageMenus && (
                    <MenuVisibilityControl
                        items={visibility.items}
                        isLoading={visibility.isLoading}
                        error={visibility.error}
                        pendingId={visibility.pendingId}
                        onToggle={visibility.toggleVisibility}
                    />
                )}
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
