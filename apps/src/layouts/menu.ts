/**
 * 菜单构建：从注册契约的路由与分组生成侧边栏菜单结构。
 * 复用约定：路由是菜单数据源，menuGroups 只提供分组标题与排序。
 * 关键约束：hidden 或 isMenu 为 false 的路由不进入菜单；权限过滤在渲染阶段完成。
 */
import type { FrontendRegister, FrontendRoute } from '@apps/types/register'

export interface MenuEntry {
    path: string
    label: string
    permission?: string
    icon?: FrontendRoute['icon']
}

export interface MenuSection {
    key: string
    title: string
    order: number
    items: MenuEntry[]
}

const DEFAULT_GROUP_KEY = 'default'

export function buildMenuSections(frontend: FrontendRegister): MenuSection[] {
    const sections = new Map<string, MenuSection>()
    sections.set(DEFAULT_GROUP_KEY, {
        key: DEFAULT_GROUP_KEY,
        title: '常用',
        order: Number.MAX_SAFE_INTEGER,
        items: [],
    })

    const groups = frontend.menuGroups ?? []
    groups.forEach((group) => {
        sections.set(group.key, {
            key: group.key,
            title: group.title,
            order: group.order ?? 0,
            items: [],
        })
    })

    const routes: FrontendRoute[] = frontend.routes.filter(
        (route) => !route.hidden && route.isMenu !== false,
    )
    routes
        .slice()
        .sort((left, right) => (left.menuOrder ?? 0) - (right.menuOrder ?? 0))
        .forEach((route) => {
            const key = route.group ?? DEFAULT_GROUP_KEY
            const section = sections.get(key)
            if (!section) return
            section.items.push({
                path: route.path,
                label: route.title,
                ...(route.permission ? { permission: route.permission } : {}),
                ...(route.icon ? { icon: route.icon } : {}),
            })
        })

    return Array.from(sections.values())
        .filter((section) => section.items.length > 0)
        .sort((left, right) => left.order - right.order)
}
