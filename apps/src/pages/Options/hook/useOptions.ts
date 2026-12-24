/**
 * 系统配置页面组合器：合并查询与写操作接口，作为页面唯一数据入口。
 * 复用约定：仅调用 useOptionsQuery 与 useOptionsMutations，不新增业务逻辑。
 * 关键约束：返回类型由子 Hook 结果类型组合而成，避免重复维护字段。
 */
'use client'

import { useOptionsMutations } from './useOptionsMutations'
import { useOptionsQuery } from './useOptionsQuery'
import type { UseOptionsMutationsResult } from './useOptionsMutations'
import type { UseOptionsQueryResult } from './useOptionsQuery'

export type UseOptionsResult = UseOptionsQueryResult & UseOptionsMutationsResult

export const useOptions = (): UseOptionsResult => {
    const query = useOptionsQuery()
    const mutations = useOptionsMutations(query.rows)

    return { ...query, ...mutations }
}
