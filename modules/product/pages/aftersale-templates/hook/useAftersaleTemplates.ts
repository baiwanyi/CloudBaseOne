/**
 * 售后模板页面组合器：合并查询与写操作接口作为页面唯一数据入口。
 * 复用约定：仅调用 useAftersaleTemplatesQuery 与 useAftersaleTemplatesMutations。
 * 关键约束：返回类型由子 Hook 结果类型组合而成。
 */
'use client'

import { useAftersaleTemplatesMutations } from './useAftersaleTemplatesMutations'
import { useAftersaleTemplatesQuery } from './useAftersaleTemplatesQuery'
import type { UseAftersaleTemplatesMutationsResult } from './useAftersaleTemplatesMutations'
import type { UseAftersaleTemplatesQueryResult } from './useAftersaleTemplatesQuery'

export type UseAftersaleTemplatesResult = UseAftersaleTemplatesQueryResult & UseAftersaleTemplatesMutationsResult

export const useAftersaleTemplates = (): UseAftersaleTemplatesResult => ({
    ...useAftersaleTemplatesQuery(),
    ...useAftersaleTemplatesMutations(),
})
