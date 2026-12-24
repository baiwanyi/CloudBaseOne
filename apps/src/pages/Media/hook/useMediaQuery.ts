/**
 * 媒体库查询 Hook：封装列表读取、分页与 MIME 筛选状态。
 * 复用约定：分页由 usePagination 管理，数据经 contentAdminService.mediaList 获取，queryKey 遵循资源前缀约定。
 * 关键约束：仅封装读取，不含写操作；筛选变更重置页码，列表空值兜底为空数组。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { usePagination } from '@apps/hooks/usePagination'
import { contentAdminService } from '@apps/services'
import type { MediaItem } from '@packages/contracts'
import { toErrorText } from '@packages/shared-utils/errorText'
import type { MediaFilter } from '../Media.types'
import { MEDIA_PAGE_SIZE, MEDIA_RESOURCE_KEY } from '../Media.types'

export interface UseMediaQueryResult {
    list: MediaItem[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    mimeFilter: MediaFilter
    setMimeFilter: (filter: MediaFilter) => void
    refresh: () => void
}

export const useMediaQuery = (): UseMediaQueryResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, MEDIA_PAGE_SIZE)
    const [mimeFilter, setMimeFilterState] = useState<MediaFilter>('all')

    const query = useQuery({
        queryKey: [MEDIA_RESOURCE_KEY, mimeFilter, page, 'list'],
        queryFn: ({ signal }) => contentAdminService.mediaList(
            MEDIA_PAGE_SIZE,
            (page - 1) * MEDIA_PAGE_SIZE,
            mimeFilter === 'all' ? '' : mimeFilter,
            '',
            { signal },
        ),
        staleTime: 30_000,
    })

    const list = query.data?.items ?? []
    const total = query.data?.total ?? 0

    const setMimeFilter = (filter: MediaFilter): void => {
        setMimeFilterState(filter)
        reset()
    }

    return {
        list,
        isLoading: query.isLoading,
        error: query.error ? toErrorText(query.error) : null,
        page,
        setPage,
        totalPages: getTotalPages(total),
        mimeFilter,
        setMimeFilter,
        refresh: () => void query.refetch(),
    }
}
