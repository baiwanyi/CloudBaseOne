/**
 * 支付记录页面组合器：合并查询与写操作接口作为页面唯一数据入口。
 * 复用约定：仅调用 usePaymentsQuery 与 usePaymentsMutations。
 * 关键约束：返回类型由子 Hook 结果类型组合而成。
 */
'use client'

import { usePaymentsMutations } from './usePaymentsMutations'
import { usePaymentsQuery } from './usePaymentsQuery'
import type { UsePaymentsMutationsResult } from './usePaymentsMutations'
import type { UsePaymentsQueryResult } from './usePaymentsQuery'

export type UsePaymentsResult = UsePaymentsQueryResult & UsePaymentsMutationsResult

export const usePayments = (): UsePaymentsResult => ({
    ...usePaymentsQuery(),
    ...usePaymentsMutations(),
})
