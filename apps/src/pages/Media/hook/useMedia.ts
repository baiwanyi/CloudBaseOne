/**
 * 媒体库页面组合器：合并查询、写操作与引用明细子域 Hook，作为页面唯一数据入口。
 * 复用约定：仅调用子 Hook 并合并返回，不新增业务逻辑或独立请求。
 * 关键约束：返回类型由子 Hook 结果类型交叉组合而成，避免重复维护字段。
 */
'use client'

import { useMediaMutations } from './useMediaMutations'
import { useMediaQuery } from './useMediaQuery'
import { useMediaRelations } from './useMediaRelations'
import type { UseMediaMutationsResult } from './useMediaMutations'
import type { UseMediaQueryResult } from './useMediaQuery'
import type { UseMediaRelationsResult } from './useMediaRelations'

export type UseMediaResult = UseMediaQueryResult & UseMediaMutationsResult & UseMediaRelationsResult

export const useMedia = (): UseMediaResult => {
    const query = useMediaQuery()
    const mutations = useMediaMutations()
    const relations = useMediaRelations()

    return { ...query, ...mutations, ...relations }
}
