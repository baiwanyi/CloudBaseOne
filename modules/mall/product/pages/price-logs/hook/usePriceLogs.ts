/**
 * 价格日志页面组合器：作为页面唯一数据入口，透传查询 Hook 结果。
 * 复用约定：仅调用 usePriceLogsQuery 并显式声明返回类型。
 * 关键约束：本页只读，不提供写操作接口。
 */
'use client'

import { usePriceLogsQuery } from './usePriceLogsQuery'
import type { UsePriceLogsQueryResult } from './usePriceLogsQuery'

export const usePriceLogs = (): UsePriceLogsQueryResult => usePriceLogsQuery()
