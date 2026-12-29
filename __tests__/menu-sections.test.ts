/**
 * 侧边栏菜单分组测试：覆盖分组构建排序与系统分组置底规则。
 * 复用约定：直接调用 buildMenuSections 纯函数，不启服务、不连数据库。
 * 关键约束：system 分组无论 groupOrder 为何都必须排在最后，其余分组按 groupOrder 升序。
 */
import { describe, expect, it } from 'vitest'
import type { MenuItem } from '@packages/contracts'
import { buildMenuSections } from '../apps/src/utils/menu-sections'

function menuItem(path: string, groupKey: string, groupTitle: string, groupOrder: number): MenuItem {
    return {
        id: 1,
        title: path,
        path,
        permission: '',
        icon: '',
        groupKey,
        groupTitle,
        groupOrder,
        order: 10,
        parentId: null,
    }
}

describe('buildMenuSections', () => {
    it('system 分组始终置底，其余分组按 groupOrder 升序', () => {
        const sections = buildMenuSections([
            menuItem('/users', 'users', '用户', 50),
            menuItem('/options', 'system', '系统', 1),
            menuItem('/', 'overview', '概览', 10),
            menuItem('/content/posts', 'content', '内容管理', 30),
        ])
        expect(sections.map((section) => section.key)).toEqual(['overview', 'content', 'users', 'system'])
    })
})
