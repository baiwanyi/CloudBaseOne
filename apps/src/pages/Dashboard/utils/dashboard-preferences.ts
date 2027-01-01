/**
 * 仪表盘偏好计算：按用户保存的顺序与隐藏集合派生可见及可配置小部件列表。
 * 复用约定：读取 @packages/contracts 的 DashboardPreferences，供 useDashboard 与单元测试共同使用。
 * 关键约束：仅按小部件 id 匹配，偏好中未知或重复的 id 不影响默认排列，不修改传入数组。
 */
import type { DashboardPreferences } from '@packages/contracts'

/** 按偏好 order 排列列表；order 未覆盖的项按原始相对顺序排在末尾 */
export const sortByPreferenceOrder = <TItem extends { readonly id: string }>(
    items: readonly TItem[],
    order: readonly string[],
): TItem[] => {
    const rank = new Map<string, number>()
    order.forEach((id, index) => {
        if (!rank.has(id)) rank.set(id, index)
    })
    return [...items].sort((left, right) => {
        const leftRank = rank.get(left.id) ?? Number.MAX_SAFE_INTEGER
        const rightRank = rank.get(right.id) ?? Number.MAX_SAFE_INTEGER
        return leftRank - rightRank
    })
}

/** 按隐藏集合过滤并按偏好顺序排序，得到最终展示的小部件列表 */
export const resolveVisibleWidgets = <TItem extends { readonly id: string }>(
    items: readonly TItem[],
    preferences: DashboardPreferences,
): TItem[] => {
    const hidden = new Set(preferences.hidden)
    return sortByPreferenceOrder(
        items.filter((item) => !hidden.has(item.id)),
        preferences.order,
    )
}
