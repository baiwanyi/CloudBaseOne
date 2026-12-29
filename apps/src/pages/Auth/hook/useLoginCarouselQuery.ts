/**
 * 登录轮播公开查询 Hook：匿名读取已启用的客户故事轮播项。
 * 复用约定：使用 React Query 缓存，queryKey 遵循 [resource, ...params, 'list'] 约定，透传取消信号。
 * 关键约束：公开端点无认证凭据，仅返回已发布文章；数据为空时不阻塞登录流程。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { publicContentService } from '@apps/services'
import type { CarouselStoryItem } from '@packages/contracts'

export interface UseLoginCarouselQueryResult {
    items: CarouselStoryItem[]
    isLoading: boolean
}

export const useLoginCarouselQuery = (): UseLoginCarouselQueryResult => {
    const query = useQuery({
        queryKey: ['content', 'public', 'carousel', 'list'],
        queryFn: ({ signal }) => publicContentService.carousel({ signal }),
        staleTime: 30_000,
    })
    return {
        items: query.data?.items ?? [],
        isLoading: query.isLoading,
    }
}
