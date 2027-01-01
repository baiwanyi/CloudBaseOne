/**
 * 仪表盘偏好计算测试：覆盖显示顺序、隐藏集合与异常偏好数据的处理。
 * 复用约定：直接调用 Dashboard 页面 utils 中的纯函数，不启动前端渲染与网络请求。
 * 关键约束：未知或重复的小部件 id 不得扰动默认排列，输入数组保持不可变。
 */
import { describe, expect, it } from 'vitest'
import { resolveVisibleWidgets, sortByPreferenceOrder } from '../apps/src/pages/Dashboard/utils/dashboard-preferences'

interface Item {
    readonly id: string
    readonly title: string
}

const ITEMS: readonly Item[] = [
    { id: 'PackageUsage', title: '套餐用量' },
    { id: 'MediaOverview', title: '媒体资源' },
    { id: 'ContentOverview', title: '内容概览' },
    { id: 'SecurityOverview', title: '安全与日志概览' },
]

describe('sortByPreferenceOrder（按用户偏好排序）', () => {
    it('按 order 重排，未列出的项保持原始相对顺序', () => {
        const result = sortByPreferenceOrder(ITEMS, ['ContentOverview', 'PackageUsage'])
        expect(result.map((item) => item.id)).toEqual([
            'ContentOverview',
            'PackageUsage',
            'MediaOverview',
            'SecurityOverview',
        ])
    })

    it('未知 id 与重复 id 不影响结果且不修改原数组', () => {
        const snapshot = [...ITEMS]
        const result = sortByPreferenceOrder(ITEMS, ['Unknown', 'MediaOverview', 'MediaOverview'])
        expect(result.map((item) => item.id)).toEqual([
            'MediaOverview',
            'PackageUsage',
            'ContentOverview',
            'SecurityOverview',
        ])
        expect(ITEMS).toEqual(snapshot)
    })
})

describe('resolveVisibleWidgets（按偏好过滤与排序）', () => {
    it('按顺序排列并过滤隐藏的小部件', () => {
        const result = resolveVisibleWidgets(ITEMS, {
            order: ['SecurityOverview', 'MediaOverview', 'PackageUsage', 'ContentOverview'],
            hidden: ['MediaOverview', 'ContentOverview'],
        })
        expect(result.map((item) => item.id)).toEqual(['SecurityOverview', 'PackageUsage'])
    })

    it('空偏好保持默认顺序与全部可见', () => {
        expect(resolveVisibleWidgets(ITEMS, { order: [], hidden: [] })).toEqual([...ITEMS])
    })
})
