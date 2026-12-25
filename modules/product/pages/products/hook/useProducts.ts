/**
 * 商品页面组合器：协调编辑目标、分类覆盖值、查询与写入 Hook。
 * 复用约定：编辑目标（新建/编辑 ID/关闭）与表单分类覆盖值由组合器持有并注入子 Hook。
 * 关键约束：子 Hook 不互相导入；打开编辑时清空分类覆盖，退出时统一复位。
 */
'use client'

import { useState } from 'react'
import { useProductsMutations } from './useProductsMutations'
import { useProductsQuery } from './useProductsQuery'
import type { UseProductsMutationsResult } from './useProductsMutations'
import type { UseProductsQueryResult } from './useProductsQuery'

/** 编辑目标：'new' 新建、number 编辑指定商品、null 列表态 */
export type ProductEditorTarget = 'new' | number | null

export type UseProductsResult = UseProductsQueryResult &
    UseProductsMutationsResult & {
        editorTarget: ProductEditorTarget
        editingId: number | null
        isEditorOpen: boolean
        openCreate: () => void
        openEdit: (id: number) => void
        closeEditor: () => void
        handleCategoryChange: (categoryId: number | null) => void
    }

export const useProducts = (): UseProductsResult => {
    const [editorTarget, setEditorTarget] = useState<ProductEditorTarget>(null)
    const [categoryOverride, setCategoryOverride] = useState<number | null | undefined>(undefined)
    const editingId = typeof editorTarget === 'number' ? editorTarget : null
    const query = useProductsQuery({ isEditorOpen: editorTarget !== null, editingId, categoryOverride })
    const mutations = useProductsMutations({ onEditorSaved: () => setEditorTarget(null) })

    const openCreate = (): void => {
        setCategoryOverride(undefined)
        setEditorTarget('new')
    }
    const openEdit = (id: number): void => {
        setCategoryOverride(undefined)
        setEditorTarget(id)
    }
    const closeEditor = (): void => {
        setCategoryOverride(undefined)
        setEditorTarget(null)
    }

    return {
        ...query,
        ...mutations,
        editorTarget,
        editingId,
        isEditorOpen: editorTarget !== null,
        openCreate,
        openEdit,
        closeEditor,
        handleCategoryChange: (categoryId) => setCategoryOverride(categoryId),
    }
}
