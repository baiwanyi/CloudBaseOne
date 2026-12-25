/**
 * 菜单构建：从数据库菜单项生成侧边栏分组结构。
 * 复用约定：菜单数据由 usePublicMenus 读取，分组键、标题与排序均来自 cms.posts/postmeta。
 * 关键约束：空权限码表示不限制访问；权限过滤仍在渲染阶段基于会话权限完成。
 */
import type { MenuItem } from '@packages/contracts'

export interface MenuEntry {
    path: string
    label: string
    icon: string
    permission?: string
}

export interface MenuSection {
    key: string
    title: string
    order: number
    items: MenuEntry[]
}

export function buildMenuSections(items: readonly MenuItem[]): MenuSection[] {
    const sections = new Map<string, MenuSection>()
    const ordered = items.slice().sort((left, right) => left.order - right.order || left.title.localeCompare(right.title))
    ordered.forEach((item) => {
        const section = sections.get(item.groupKey) ?? {
            key: item.groupKey,
            title: item.groupTitle,
            order: item.groupOrder,
            items: [],
        }
        section.items.push({
            path: item.path,
            label: item.title,
            icon: item.icon,
            ...(item.permission.length > 0 ? { permission: item.permission } : {}),
        })
        sections.set(item.groupKey, section)
    })

    return Array.from(sections.values())
        .sort((left, right) => left.order - right.order)
}
