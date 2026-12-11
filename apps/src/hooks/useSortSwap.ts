/**
 * 相邻项排序交换 Hook，为上移/下移操作计算新排序值。
 * 复用约定：输入项统一具备 id 与 sort 字段，更新通过回调交还调用方。
 * 关键约束：边界项不可继续移动，排序值相等时按相邻值再偏移一位。
 */
'use client'

import { useCallback, useMemo } from 'react'

export interface SortableItem {
    id: number
    sort: number
}

interface SiblingInfo {
    prevId?: number
    prevSort?: number
    nextId?: number
    nextSort?: number
}

const buildSiblingMap = (items: SortableItem[]): Map<number, SiblingInfo> => {
    const map = new Map<number, SiblingInfo>()
    items.forEach((item, index) => {
        const prev = index > 0 ? items[index - 1] : undefined
        const next = index < items.length - 1 ? items[index + 1] : undefined
        map.set(item.id, {
            prevId: prev?.id,
            prevSort: prev?.sort,
            nextId: next?.id,
            nextSort: next?.sort,
        })
    })
    return map
}

export const useSortSwap = (
    items: SortableItem[],
    onUpdateSort: (id: number, sort: number) => void,
) => {
    const siblingMap = useMemo(() => buildSiblingMap(items), [items])

    const handleMoveUp = useCallback(
        (id: number, currentSort: number) => {
            const info = siblingMap.get(id)
            if (!info || info.prevId == null || info.prevSort == null) return
            const newSort = info.prevSort === currentSort
                ? info.prevSort - 1
                : info.prevSort
            onUpdateSort(id, newSort)
            onUpdateSort(info.prevId, currentSort)
        },
        [siblingMap, onUpdateSort],
    )

    const handleMoveDown = useCallback(
        (id: number, currentSort: number) => {
            const info = siblingMap.get(id)
            if (!info || info.nextId == null || info.nextSort == null) return
            const newSort = info.nextSort === currentSort
                ? info.nextSort + 1
                : info.nextSort
            onUpdateSort(id, newSort)
            onUpdateSort(info.nextId, currentSort)
        },
        [siblingMap, onUpdateSort],
    )

    const canMoveUp = useCallback(
        (id: number): boolean => siblingMap.get(id)?.prevId != null,
        [siblingMap],
    )
    const canMoveDown = useCallback(
        (id: number): boolean => siblingMap.get(id)?.nextId != null,
        [siblingMap],
    )

    return { handleMoveUp, handleMoveDown, canMoveUp, canMoveDown }
}
