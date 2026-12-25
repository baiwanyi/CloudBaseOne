/**
 * 分类管理页组合器：按固定分类法合并查询与写操作接口。
 * 复用约定：仅调用 useTermsQuery 与 useTermsMutations，返回类型由子 Hook 结果类型组合而成。
 * 关键约束：分类法由路由决定，子 Hook 之间不互相导入。
 */
'use client'

import { useTermsMutations } from './useTermsMutations'
import { useTermsQuery } from './useTermsQuery'
import type { TermTaxonomy } from '../Content.types'
import type { UseTermsMutationsResult } from './useTermsMutations'
import type { UseTermsQueryResult } from './useTermsQuery'

export type UseTermsResult = UseTermsQueryResult & UseTermsMutationsResult

export const useTerms = (taxonomy: TermTaxonomy): UseTermsResult => ({
    ...useTermsQuery(taxonomy),
    ...useTermsMutations(taxonomy),
})
