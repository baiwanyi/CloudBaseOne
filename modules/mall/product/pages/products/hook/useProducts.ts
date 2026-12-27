/**
 * 商品页面组合器：协调编辑目标、分类覆盖值、查询与写入 Hook。
 * 复用约定：编辑目标可由内部状态或路由参数驱动，列表页与独立编辑页共用本组合器。
 * 关键约束：编辑目标使用不可变 publicId（UUID），内部数字 id 仅由商品详情承担写入；退出时统一复位并通知路由返回列表。
 */
'use client'

import { useState } from 'react'
import { useProductsMutations } from './useProductsMutations'
import { useProductsQuery } from './useProductsQuery'
import type { UseProductsMutationsResult } from './useProductsMutations'
import type { UseProductsQueryResult } from './useProductsQuery'

/** 编辑目标：'new' 新建、string 编辑指定商品 publicId、null 列表态 */
export type ProductEditorTarget = 'new' | string | null

/** 路由驱动的编辑目标：'create' 新建、string 编辑指定商品 publicId、null 非法态 */
export type ProductRouteTarget = 'create' | string | null

export interface UseProductsParams {
    /** 传入时由路由控制编辑态，内部状态不再参与 */
    readonly routeTarget?: ProductRouteTarget
    /** 保存成功或取消编辑时触发，供编辑页导航回列表 */
    readonly onEditorClose?: () => void
}

export type UseProductsResult = UseProductsQueryResult &
    UseProductsMutationsResult & {
        editorTarget: ProductEditorTarget
        editingPublicId: string | null
        isEditorOpen: boolean
        openCreate: () => void
        openEdit: (publicId: string) => void
        closeEditor: () => void
        handleCategoryChange: (categoryId: number | null) => void
    }

/** 将路由目标归一为编辑目标 */
function resolveEditorTarget(
    routeTarget: ProductRouteTarget | undefined,
    stateTarget: ProductEditorTarget,
): ProductEditorTarget {
    if (routeTarget === undefined) return stateTarget
    return routeTarget === 'create' ? 'new' : routeTarget
}

export const useProducts = (params: UseProductsParams = {}): UseProductsResult => {
    const { routeTarget, onEditorClose } = params
    const [stateTarget, setStateTarget] = useState<ProductEditorTarget>(null)
    const [categoryOverride, setCategoryOverride] = useState<number | null | undefined>(undefined)
    const editorTarget = resolveEditorTarget(routeTarget, stateTarget)
    const editingPublicId = typeof editorTarget === 'string' ? editorTarget : null
    const query = useProductsQuery({ isEditorOpen: editorTarget !== null, editingPublicId, categoryOverride })
    const mutations = useProductsMutations({
        onEditorSaved: () => {
            setStateTarget(null)
            setCategoryOverride(undefined)
            onEditorClose?.()
        },
    })

    const openCreate = (): void => {
        setCategoryOverride(undefined)
        setStateTarget('new')
    }
    const openEdit = (publicId: string): void => {
        setCategoryOverride(undefined)
        setStateTarget(publicId)
    }
    const closeEditor = (): void => {
        setCategoryOverride(undefined)
        setStateTarget(null)
        onEditorClose?.()
    }

    return {
        ...query,
        ...mutations,
        editorTarget,
        editingPublicId,
        isEditorOpen: editorTarget !== null,
        openCreate,
        openEdit,
        closeEditor,
        handleCategoryChange: (categoryId) => setCategoryOverride(categoryId),
    }
}
