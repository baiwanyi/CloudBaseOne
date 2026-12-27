/**
 * 场景商品定价查询 Hook：读取场景商品列表与商品筛选选项。
 * 复用约定：数据经 sceneService 获取，商品选项经契约端点只读访问商品模块。
 * 关键约束：空列表兜底为空数组，查询错误合并为页面级文案。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { sceneService } from '../../../services/scene.service'

export interface UseSceneProductsQueryResult {
    sceneProducts: Awaited<ReturnType<typeof sceneService.listSceneProducts>>
    products: Awaited<ReturnType<typeof sceneService.listProductOptions>>
    sceneId: number | null
    setSceneId: (sceneId: number | null) => void
    isLoading: boolean
    error: string | null
}

export const useSceneProductsQuery = (): UseSceneProductsQueryResult => {
    const [sceneId, setSceneId] = useState<number | null>(null)
    const listQuery = useQuery({
        queryKey: ['scene-products', 'list', sceneId],
        queryFn: () => sceneService.listSceneProducts(sceneId),
    })
    const productsQuery = useQuery({
        queryKey: ['product-products', 'list', 1, '', null, null, 'all'],
        queryFn: () => sceneService.listProductOptions(),
    })
    const firstError = listQuery.error ?? productsQuery.error
    return {
        sceneProducts: listQuery.data ?? [],
        products: productsQuery.data ?? [],
        sceneId,
        setSceneId,
        isLoading: listQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
    }
}
