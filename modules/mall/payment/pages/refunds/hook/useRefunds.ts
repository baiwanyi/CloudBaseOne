/**
 * 退款审批页面组合器：合并查询与写操作接口作为页面唯一数据入口。
 * 复用约定：仅调用 useRefundsQuery 与 useRefundsMutations。
 * 关键约束：返回类型由子 Hook 结果类型组合而成。
 */
'use client'

import { useRefundsMutations } from './useRefundsMutations'
import { useRefundsQuery } from './useRefundsQuery'
import type { UseRefundsMutationsResult } from './useRefundsMutations'
import type { UseRefundsQueryResult } from './useRefundsQuery'

export type UseRefundsResult = UseRefundsQueryResult & UseRefundsMutationsResult

export const useRefunds = (): UseRefundsResult => ({
    ...useRefundsQuery(),
    ...useRefundsMutations(),
})
