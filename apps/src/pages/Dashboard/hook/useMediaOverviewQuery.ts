/**
 * 媒体资源概览子域 Query Hook：读取当前租户文件库的媒体文件总数。
 * 复用约定：复用 fileService.usage 只读端点与 @packages/contracts 的 FileUsageResult 契约，由 TanStack Query 轮询缓存。
 * 关键约束：仅展示文件计数，不返回文件明细或存储凭证；首次加载失败显示错误态而非持续加载。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { fileService } from '@apps/services'
import type { FileUsageResult } from '@packages/contracts'

export interface UseMediaOverviewQueryResult {
    data: FileUsageResult | undefined
    isLoading: boolean
    isError: boolean
}

export const useMediaOverviewQuery = (refreshInterval: number): UseMediaOverviewQueryResult => {
    const { data, isLoading, isError } = useQuery({
        queryKey: ['dashboard', 'media-overview', 'detail'],
        queryFn: ({ signal }) => fileService.usage(signal),
        refetchInterval: refreshInterval * 1000,
        staleTime: 60_000,
        retry: 0,
    })

    return { data, isLoading, isError }
}
