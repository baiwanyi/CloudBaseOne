/**
 * 日志控制台组合器：合并查询与导出接口，作为页面唯一数据入口。
 * 复用约定：仅调用 useOperationLogsQuery 与 useOperationLogsMutations，由组合器注入查询条件，不新增业务逻辑。
 * 关键约束：返回类型由子 Hook 结果类型组合而成，避免重复维护字段。
 */
'use client'

import { useOperationLogsMutations } from './useOperationLogsMutations'
import { useOperationLogsQuery } from './useOperationLogsQuery'
import type { UseOperationLogsMutationsResult } from './useOperationLogsMutations'
import type { UseOperationLogsQueryResult } from './useOperationLogsQuery'

export type UseOperationLogsResult = UseOperationLogsQueryResult & UseOperationLogsMutationsResult

export const useOperationLogs = (): UseOperationLogsResult => {
    const query = useOperationLogsQuery()
    const mutations = useOperationLogsMutations(query.queryInput)

    return { ...query, ...mutations }
}
