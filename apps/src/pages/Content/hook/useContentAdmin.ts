/**
 * 管理端内容 Hook：以 TanStack Query 管理内容列表、详情与增删改发布。
 * 复用约定：queryKey 遵循 [resource, ...params, 'list'|'detail'] 约定；写操作成功后失效列表与详情缓存。
 * 关键约束：仅经会话鉴权的管理端点操作，不接触管理密钥；错误以字符串暴露给调用方。
 */
'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { contentAdminService } from '@apps/services'
import type { AdminPostDetail, AdminPostItem, ContentUpsertInput, PostType } from '@packages/contracts'

const LIST_KEY = ['content', 'admin', 'list'] as const
const DETAIL_KEY = ['content', 'admin', 'detail'] as const

interface MutationResult {
    ok: boolean
    error: string | null
}

export function useContentAdmin(postType: PostType = 'post'): {
    items: AdminPostItem[]
    isLoading: boolean
    error: string | null
    refresh: () => void
    upsert: (input: ContentUpsertInput) => Promise<MutationResult>
    remove: (id: number) => Promise<MutationResult>
    publish: (id: number, status: 'draft' | 'published') => Promise<MutationResult>
    getDetail: (id: number) => Promise<AdminPostDetail | null>
} {
    const queryClient = useQueryClient()
    const query = useQuery({
        queryKey: [...LIST_KEY, postType, 'list'],
        queryFn: ({ signal }) => contentAdminService.list(postType, '', { signal }),
        staleTime: 30_000,
    })

    const invalidate = (): Promise<void> => Promise.all([
        queryClient.invalidateQueries({ queryKey: LIST_KEY }),
        queryClient.invalidateQueries({ queryKey: DETAIL_KEY }),
    ]).then(() => undefined)

    const runMutation = (task: () => Promise<unknown>): Promise<MutationResult> => task()
        .then(async () => {
            await invalidate()
            return { ok: true, error: null }
        })
        .catch((error: unknown) => ({
            ok: false,
            error: error instanceof Error ? error.message : '操作失败',
        }))

    const getDetail = async (id: number): Promise<AdminPostDetail | null> => {
        try {
            const result = await contentAdminService.get(id)
            return result.item
        } catch {
            return null
        }
    }

    return {
        items: query.data?.items ?? [],
        isLoading: query.isLoading,
        error: query.error ? '获取内容列表失败' : null,
        refresh: () => void query.refetch(),
        upsert: (input) => runMutation(() => contentAdminService.upsert(input)),
        remove: (id) => runMutation(() => contentAdminService.remove(id)),
        publish: (id, status) => runMutation(() => contentAdminService.publish(id, status)),
        getDetail,
    }
}
