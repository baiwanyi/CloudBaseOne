/**
 * 内容概览子域 Query Hook：汇总文章总数、发布状态与分类规模。
 * 复用约定：复用 contentAdminService 只读端点，由 TanStack Query 并行聚合与缓存，结果类型取自 Dashboard.types。
 * 关键约束：仅读取白名单 DTO 计数，不直连数据库；首次失败不自动重试，错误态由小部件展示。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { contentAdminService } from '@apps/services'
import type { ContentOverviewData } from '../Dashboard.types'

export interface UseContentOverviewQueryResult {
    data: ContentOverviewData | undefined
    isLoading: boolean
    isError: boolean
}

export const useContentOverviewQuery = (refreshInterval: number): UseContentOverviewQueryResult => {
    const { data, isLoading, isError } = useQuery({
        queryKey: ['dashboard', 'content-overview', 'detail'],
        queryFn: async ({ signal }) => {
            const [all, published, draft, categories] = await Promise.all([
                contentAdminService.count('post', '', { signal }),
                contentAdminService.count('post', 'published', { signal }),
                contentAdminService.count('post', 'draft', { signal }),
                contentAdminService.terms('category', { signal }),
            ])
            return {
                total: all.total,
                published: published.total,
                draft: draft.total,
                categories: categories.items.length,
            }
        },
        refetchInterval: refreshInterval * 1000,
        staleTime: 60_000,
        retry: 0,
    })

    return { data, isLoading, isError }
}
