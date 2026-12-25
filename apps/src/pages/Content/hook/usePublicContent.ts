/**
 * 公开内容 Hook：以 TanStack Query 读取已发布公开内容列表与详情。
 * 复用约定：queryKey 遵循 [resource, ...params, 'list'|'detail'] 约定，支持按条件启用查询。
 * 关键约束：仅请求公开端点，不下发管理凭据；未配置场景由调用方通过 enabled 关闭查询。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { publicContentService } from '@apps/services'
import type { PostType, PublicPostDetail, PublicPostItem } from '@packages/contracts'

export function usePublicContentList(postType: PostType = 'post', limit = 20, enabled = true): {
    items: PublicPostItem[]
    isLoading: boolean
    error: string | null
} {
    const query = useQuery({
        queryKey: ['content', 'public', postType, 'list'],
        queryFn: ({ signal }) => publicContentService.list(postType, limit, 0, { signal }),
        enabled,
        staleTime: 30_000,
    })
    return {
        items: query.data?.items ?? [],
        isLoading: query.isLoading,
        error: query.error ? '获取公开内容失败' : null,
    }
}

export function usePublicPost(publicId: string | null, postType: PostType = 'post'): {
    item: PublicPostDetail | null
    isLoading: boolean
    error: string | null
} {
    const query = useQuery({
        queryKey: ['content', 'public', postType, publicId, 'detail'],
        queryFn: ({ signal }) => publicContentService.detail(publicId ?? '', postType, { signal }),
        enabled: publicId !== null && publicId.length > 0,
        staleTime: 30_000,
    })
    return {
        item: query.data?.item ?? null,
        isLoading: query.isLoading,
        error: query.error ? '获取内容详情失败' : null,
    }
}
