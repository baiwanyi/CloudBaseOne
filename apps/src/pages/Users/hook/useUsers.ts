/**
 * 用户管理页面组合器：合并只读查询与写操作接口，作为页面唯一数据入口。
 * 复用约定：仅调用 useUsersQuery 与 useUsersMutations，不新增业务逻辑。
 * 关键约束：返回类型由子 Hook 结果类型组合而成，避免重复维护字段。
 */
'use client'

import { useUsersMutations } from './useUsersMutations'
import { useUsersQuery } from './useUsersQuery'
import type { UseUsersMutationsResult } from './useUsersMutations'
import type { UseUsersQueryResult } from './useUsersQuery'

export type UseUsersResult = UseUsersQueryResult & UseUsersMutationsResult

export const useUsers = (): UseUsersResult => {
    const query = useUsersQuery()
    const mutations = useUsersMutations()

    return { ...query, ...mutations }
}
