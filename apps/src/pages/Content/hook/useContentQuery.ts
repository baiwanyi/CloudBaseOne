/**
 * 内容列表查询 Hook：分页读取管理列表，并读取已注册类型目录与单条详情。
 * 复用约定：分页状态由 usePagination 管理，queryKey 遵循 [resource, ...params, 'list']，数据经 contentAdminService 获取。
 * 关键约束：每页条数由调用方传入；列表与类型目录空值兜底为空数组，总页数至少为 1。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { usePagination } from '@apps/hooks/usePagination'
import { contentAdminService } from '@apps/services'
import type { AdminPostDetail, AdminPostItem, PostType, PostTypeDefinition } from '@packages/contracts'

export const CONTENT_PAGE_SIZE = 20

export interface UseContentQueryResult {
    list: AdminPostItem[]
    page: number
    setPage: (page: number) => void
    totalPages: number
    resetPage: () => void
    postTypes: readonly PostTypeDefinition[]
    isLoading: boolean
    error: string | null
    getDetail: (id: number) => Promise<AdminPostDetail | null>
}

export const useContentQuery = (postType: PostType): UseContentQueryResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, CONTENT_PAGE_SIZE)
    const listQuery = useQuery({
        queryKey: ['content', 'admin', postType, page, 'list'],
        queryFn: ({ signal }) => contentAdminService.listPaged(postType, page, CONTENT_PAGE_SIZE, { signal }),
        staleTime: 30_000,
    })
    const typesQuery = useQuery({
        queryKey: ['content', 'post-types', 'list'],
        queryFn: ({ signal }) => contentAdminService.postTypes({ signal }),
    })

    const getDetail = async (id: number): Promise<AdminPostDetail | null> => {
        try {
            const result = await contentAdminService.get(id)
            return result.item
        } catch {
            return null
        }
    }

    return {
        list: listQuery.data?.items ?? [],
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
        resetPage: reset,
        postTypes: (typesQuery.data?.items ?? []).filter((item) => item.showUi),
        isLoading: listQuery.isLoading,
        error: listQuery.error ? '获取内容列表失败' : (typesQuery.error ? '获取内容类型失败' : null),
        getDetail,
    }
}
