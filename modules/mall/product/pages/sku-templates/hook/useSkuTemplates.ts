/**
 * SKU 模板页面组合器：合并查询与写操作接口作为页面唯一数据入口。
 * 复用约定：仅调用 useSkuTemplatesQuery 与 useSkuTemplatesMutations。
 * 关键约束：返回类型由子 Hook 结果类型组合而成。
 */
'use client'

import { useSkuTemplatesMutations } from './useSkuTemplatesMutations'
import { useSkuTemplatesQuery } from './useSkuTemplatesQuery'
import type { UseSkuTemplatesMutationsResult } from './useSkuTemplatesMutations'
import type { UseSkuTemplatesQueryResult } from './useSkuTemplatesQuery'

export type UseSkuTemplatesResult = UseSkuTemplatesQueryResult & UseSkuTemplatesMutationsResult

export const useSkuTemplates = (): UseSkuTemplatesResult => ({
    ...useSkuTemplatesQuery(),
    ...useSkuTemplatesMutations(),
})
