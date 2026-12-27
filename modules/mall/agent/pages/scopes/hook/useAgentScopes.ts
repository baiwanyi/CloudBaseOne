/**
 * 代理商商品范围页面组合器：合并查询与写操作接口作为页面唯一数据入口。
 * 复用约定：仅调用 useAgentScopesQuery 与 useAgentScopesMutations。
 * 关键约束：返回类型由子 Hook 结果类型组合而成。
 */
'use client'

import { useAgentScopesMutations } from './useAgentScopesMutations'
import { useAgentScopesQuery } from './useAgentScopesQuery'
import type { UseAgentScopesMutationsResult } from './useAgentScopesMutations'
import type { UseAgentScopesQueryResult } from './useAgentScopesQuery'

export type UseAgentScopesResult = UseAgentScopesQueryResult & UseAgentScopesMutationsResult

export const useAgentScopes = (): UseAgentScopesResult => ({
    ...useAgentScopesQuery(),
    ...useAgentScopesMutations(),
})
