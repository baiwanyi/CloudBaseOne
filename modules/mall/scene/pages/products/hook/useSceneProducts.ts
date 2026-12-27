/**
 * 场景商品定价页面组合器：合并查询与写操作接口作为页面唯一数据入口。
 * 复用约定：仅调用 useSceneProductsQuery 与 useSceneProductsMutations。
 * 关键约束：返回类型由子 Hook 结果类型组合而成。
 */
'use client'

import { useSceneProductsMutations } from './useSceneProductsMutations'
import { useSceneProductsQuery } from './useSceneProductsQuery'
import type { UseSceneProductsMutationsResult } from './useSceneProductsMutations'
import type { UseSceneProductsQueryResult } from './useSceneProductsQuery'

export type UseSceneProductsResult = UseSceneProductsQueryResult & UseSceneProductsMutationsResult

export const useSceneProducts = (): UseSceneProductsResult => ({
    ...useSceneProductsQuery(),
    ...useSceneProductsMutations(),
})
