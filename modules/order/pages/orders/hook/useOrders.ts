/**
 * 订单页面组合器：合并查询与写操作接口作为页面唯一数据入口。
 * 复用约定：仅调用 useOrdersQuery 与 useOrdersMutations。
 * 关键约束：返回类型由子 Hook 结果类型组合而成。
 */
'use client'

import { useOrdersMutations } from './useOrdersMutations'
import { useOrdersQuery } from './useOrdersQuery'
import type { UseOrdersMutationsResult } from './useOrdersMutations'
import type { UseOrdersQueryResult } from './useOrdersQuery'

export type UseOrdersResult = UseOrdersQueryResult & UseOrdersMutationsResult

export const useOrders = (): UseOrdersResult => ({
    ...useOrdersQuery(),
    ...useOrdersMutations(),
})
