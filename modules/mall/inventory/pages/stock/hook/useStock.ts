/**
 * 库存页面组合器：合并查询与写操作接口
 * 复用约定：仅调用 useStockQuery 与 useStockMutations。
 * 关键约束：返回类型由子 Hook 结果类型组合而成。
 */
'use client'

import { useStockMutations } from './useStockMutations'
import { useStockQuery } from './useStockQuery'
import type { UseStockMutationsResult } from './useStockMutations'
import type { UseStockQueryResult } from './useStockQuery'

export type UseStockResult = UseStockQueryResult & UseStockMutationsResult

export const useStock = (): UseStockResult => ({
    ...useStockQuery(),
    ...useStockMutations(),
})
