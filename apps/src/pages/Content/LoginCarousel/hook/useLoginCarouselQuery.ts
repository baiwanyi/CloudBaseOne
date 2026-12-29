/**
 * 登录轮播列表查询 Hook：读取「客户故事」分类下的文章及展示元数据。
 * 复用约定：使用 React Query 统一缓存，queryKey 遵循 [resource, ...params, 'list'] 约定。
 * 关键约束：分类过滤与已发布过滤由后端 RPC 强制，前端不自行筛选或拼接数据。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { contentAdminService } from '@apps/services'
import type { UseLoginCarouselQueryResult } from '../LoginCarousel.types'

export const useLoginCarouselQuery = (): UseLoginCarouselQueryResult => {
    const query = useQuery({
        queryKey: ['content', 'admin', 'carousel', 'list'],
        queryFn: ({ signal }) => contentAdminService.carouselList({ signal }),
    })
    return {
        items: query.data?.items ?? [],
        isLoading: query.isLoading,
        error: query.error instanceof Error ? query.error.message : null,
    }
}
