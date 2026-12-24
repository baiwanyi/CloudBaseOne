/**
 * 分类管理页组合器：合并查询与写操作接口，并协调当前分类法状态。
 * 复用约定：仅调用 useTermsQuery 与 useTermsMutations，返回类型由子 Hook 结果类型组合而成。
 * 关键约束：分类法切换后由页面重新发起对应分类法的查询，子 Hook 之间不互相导入。
 */
'use client'

import { useState } from 'react'
import { useTermsMutations } from './useTermsMutations'
import { useTermsQuery } from './useTermsQuery'
import type { TermTaxonomy } from '../Content.types'
import type { UseTermsMutationsResult } from './useTermsMutations'
import type { UseTermsQueryResult } from './useTermsQuery'

export type UseTermsResult = {
    taxonomy: TermTaxonomy
    setTaxonomy: (value: TermTaxonomy) => void
} & UseTermsQueryResult & UseTermsMutationsResult

export const useTerms = (): UseTermsResult => {
    const [taxonomy, setTaxonomy] = useState<TermTaxonomy>('category')
    const query = useTermsQuery(taxonomy)
    const mutations = useTermsMutations(taxonomy)

    return { taxonomy, setTaxonomy, ...query, ...mutations }
}
