/**
 * 对账差异页面组合器：作为页面唯一数据入口，透传查询 Hook 结果。
 * 复用约定：仅调用 useReconciliationQuery 并显式声明返回类型。
 * 关键约束：本页只读，不提供写操作接口。
 */
'use client'

import { useReconciliationQuery } from './useReconciliationQuery'
import type { UseReconciliationQueryResult } from './useReconciliationQuery'

export const useReconciliation = (): UseReconciliationQueryResult => useReconciliationQuery()
