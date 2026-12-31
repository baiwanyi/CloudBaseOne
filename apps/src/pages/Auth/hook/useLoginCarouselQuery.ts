/**
 * 登录轮播公开查询 Hook：匿名读取「客户故事」分类已发布文章。
 * 复用约定：使用 React Query 缓存，queryKey 遵循 [resource, ...params, 'list'] 约定，透传取消信号；查询选项供路由预取共享。
 * 关键约束：公开端点无认证凭据，仅返回已发布文章；数据为空时不阻塞登录流程。
 */
'use client'

import { queryOptions, useQuery } from '@tanstack/react-query'
import { publicContentService } from '@apps/services'
import type { CarouselPostItem } from '@packages/contracts'

export interface UseLoginCarouselQueryResult {
    items: CarouselPostItem[]
    isLoading: boolean
}

/** 登录轮播查询选项：由组件 Hook 与登录路由 loader 共享同一缓存条目 */
export const loginCarouselQueryOptions = queryOptions({
    queryKey: ['content', 'public', 'carousel', 'list'],
    queryFn: ({ signal }) => publicContentService.carousel({ signal }),
    staleTime: 30_000,
})

export const useLoginCarouselQuery = (): UseLoginCarouselQueryResult => {
    const query = useQuery(loginCarouselQueryOptions)
    return {
        items: query.data?.items ?? [],
        isLoading: query.isLoading,
    }
}
