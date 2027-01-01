/**
 * 内容列表查询 Hook：分页读取管理列表，支持标题关键词、分类筛选与排序，并读取已注册类型目录。
 * 复用约定：分页状态由 usePagination 管理，关键词经 useDebounce 收敛后入查询，queryKey 遵循 [resource, ...params, 'list']；
 * 数据经 contentAdminService 获取，筛选与排序变更即回到第一页。
 * 关键约束：每页条数由调用方传入；列表与类型目录空值兜底为空数组，总页数至少为 1；
 * 空关键词不进入请求参数，排序默认发布时间倒序且始终下传。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { useDebounce, usePagination, useTranslation } from '@apps/hooks'
import { contentAdminService } from '@apps/services'
import type { AdminPostItem, ContentListSort, PostType, PostTypeDefinition } from '@packages/contracts'

export const CONTENT_PAGE_SIZE = 20
const KEYWORD_DEBOUNCE_MS = 300
const DEFAULT_SORT: ContentListSort = 'time_desc'

export interface UseContentQueryResult {
    list: AdminPostItem[]
    page: number
    setPage: (page: number) => void
    totalPages: number
    resetPage: () => void
    keyword: string
    categoryId: number | null
    sort: ContentListSort
    setKeyword: (keyword: string) => void
    setCategoryId: (categoryId: number | null) => void
    setSort: (sort: ContentListSort) => void
    postTypes: readonly PostTypeDefinition[]
    isLoading: boolean
    error: string | null
}

export const useContentQuery = (postType: PostType): UseContentQueryResult => {
    const { t } = useTranslation()
    const { page, setPage, getTotalPages, reset } = usePagination(1, CONTENT_PAGE_SIZE)
    const [keyword, setKeywordState] = useState('')
    const [categoryId, setCategoryIdState] = useState<number | null>(null)
    const [sort, setSortState] = useState<ContentListSort>(DEFAULT_SORT)
    const normalizedKeyword = useDebounce(keyword.trim(), KEYWORD_DEBOUNCE_MS)
    const listQuery = useQuery({
        queryKey: ['content', 'admin', postType, page, normalizedKeyword, categoryId, sort, 'list'],
        queryFn: ({ signal }) =>
            contentAdminService.listPaged(
                postType,
                page,
                CONTENT_PAGE_SIZE,
                {
                    ...(normalizedKeyword === '' ? {} : { keyword: normalizedKeyword }),
                    ...(categoryId === null ? {} : { categoryId }),
                    sort,
                },
                { signal },
            ),
        staleTime: 30_000,
    })
    const typesQuery = useQuery({
        queryKey: ['content', 'post-types', 'list'],
        queryFn: ({ signal }) => contentAdminService.postTypes({ signal }),
    })

    const setKeyword = useCallback(
        (next: string): void => {
            setKeywordState(next)
            reset()
        },
        [reset],
    )
    const setCategoryId = useCallback(
        (next: number | null): void => {
            setCategoryIdState(next)
            reset()
        },
        [reset],
    )
    const setSort = useCallback(
        (next: ContentListSort): void => {
            setSortState(next)
            reset()
        },
        [reset],
    )

    return {
        list: listQuery.data?.items ?? [],
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
        resetPage: reset,
        keyword,
        categoryId,
        sort,
        setKeyword,
        setCategoryId,
        setSort,
        postTypes: (typesQuery.data?.items ?? []).filter((item) => item.showUi),
        isLoading: listQuery.isLoading,
        error: listQuery.error
            ? t('content.toast.listFailed')
            : typesQuery.error
              ? t('content.toast.typesFailed')
              : null,
    }
}
