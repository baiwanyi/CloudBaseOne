/**
 * 对账差异页面组合器：合并查询与写操作接口作为页面唯一数据入口。
 * 复用约定：仅调用 useReconciliationQuery 与 useReconciliationMutations。
 * 关键约束：返回类型由子 Hook 结果类型组合而成。
 */
'use client'

import { useReconciliationMutations } from './useReconciliationMutations'
import { useReconciliationQuery } from './useReconciliationQuery'
import type { UseReconciliationMutationsResult } from './useReconciliationMutations'
import type { UseReconciliationQueryResult } from './useReconciliationQuery'

export type UseReconciliationResult = UseReconciliationQueryResult & UseReconciliationMutationsResult

export const useReconciliation = (): UseReconciliationResult => ({
    ...useReconciliationQuery(),
    ...useReconciliationMutations(),
})
