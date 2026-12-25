/**
 * 品牌页面组合器：合并查询与写操作接口，作为页面唯一数据入口。
 * 复用约定：仅调用 useBrandsQuery 与 useBrandsMutations，不新增业务逻辑。
 * 关键约束：返回类型由子 Hook 结果类型组合而成，避免重复维护字段。
 */
'use client'

import { useBrandsMutations } from './useBrandsMutations'
import { useBrandsQuery } from './useBrandsQuery'
import type { UseBrandsMutationsResult } from './useBrandsMutations'
import type { UseBrandsQueryResult } from './useBrandsQuery'

export type UseBrandsResult = UseBrandsQueryResult & UseBrandsMutationsResult

export const useBrands = (): UseBrandsResult => {
    const query = useBrandsQuery()
    const mutations = useBrandsMutations()

    return { ...query, ...mutations }
}
