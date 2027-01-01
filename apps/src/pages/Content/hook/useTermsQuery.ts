/**
 * 分类列表查询 Hook：按分类法与排序读取管理端分类目录。
 * 复用约定：queryKey 遵循 [resource, ...params, 'list']，经 contentAdminService 读取全量分类；排序状态由本 Hook 持有。
 * 关键约束：默认按名称升序；列表空值兜底为空数组；读取失败以中文文案暴露给调用方；refetch 供错误重试使用。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { contentAdminService } from '@apps/services'
import type { TermItem, TermListSort } from '@packages/contracts'
import type { TermTaxonomy } from '../Content.types'

const DEFAULT_SORT: TermListSort = 'name_asc'

export interface UseTermsQueryResult {
    items: TermItem[]
    sort: TermListSort
    setSort: (sort: TermListSort) => void
    isLoading: boolean
    error: string | null
    refetch: () => void
}

export const useTermsQuery = (taxonomy: TermTaxonomy): UseTermsQueryResult => {
    const { t } = useTranslation()
    const [sort, setSort] = useState<TermListSort>(DEFAULT_SORT)
    const query = useQuery({
        queryKey: ['content', 'terms', taxonomy, sort, 'list'],
        queryFn: ({ signal }) => contentAdminService.terms(taxonomy, { signal }, sort),
    })
    return {
        items: query.data?.items ?? [],
        sort,
        setSort,
        isLoading: query.isLoading,
        error: query.error
            ? taxonomy === 'tag'
                ? t('content.toast.tagsFailed')
                : t('content.toast.categoriesFailed')
            : null,
        refetch: query.refetch,
    }
}
