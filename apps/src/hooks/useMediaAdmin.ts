/**
 * 管理端媒体 Hook：用 TanStack Query 管理媒体列表，并封装上传、改名、删除与引用查询。
 * 复用约定：列表与写操作走统一内容服务，上传复用 uploadMediaFile 的 presign/confirm 核心。
 * 关键约束：单个文件默认上限 10MB 且仅 5 类图片；写操作成功后按资源键失效列表缓存。
 */
'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCloudBase } from '@apps/cloudbase'
import { contentAdminService } from '@apps/services'
import type { MediaItem, MediaUploadOptions, UploadRelationRef } from '@packages/contracts'
import { uploadMediaFile } from './useMediaUpload'

const LIST_KEY = ['content', 'admin', 'media'] as const

interface MutationResult {
    ok: boolean
    error: string | null
}

export interface UseMediaAdminResult {
    items: MediaItem[]
    isLoading: boolean
    error: string | null
    refresh: () => void
    upload: (file: File, options?: MediaUploadOptions) => Promise<MutationResult>
    rename: (id: number, title: string) => Promise<MutationResult>
    remove: (id: number) => Promise<MutationResult>
    relations: (id: number) => Promise<UploadRelationRef[]>
}

/** 管理端媒体列表与操作入口 */
export function useMediaAdmin(mimeType = ''): UseMediaAdminResult {
    const queryClient = useQueryClient()
    const { app } = useCloudBase()
    const query = useQuery({
        queryKey: [...LIST_KEY, mimeType || 'all', 'list'],
        queryFn: ({ signal }) => contentAdminService.mediaList(100, 0, mimeType, '', { signal }),
        staleTime: 30_000,
    })

    const invalidate = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: LIST_KEY })
    }

    const runMutation = (task: () => Promise<unknown>): Promise<MutationResult> => task()
        .then(async () => {
            await invalidate()
            return { ok: true, error: null }
        })
        .catch((error: unknown) => ({
            ok: false,
            error: error instanceof Error ? error.message : '操作失败',
        }))

    return {
        items: query.data?.items ?? [],
        isLoading: query.isLoading,
        error: query.error ? '获取媒体列表失败' : null,
        refresh: () => void query.refetch(),
        upload: (file, options) => runMutation(() => uploadMediaFile(file, app, options)),
        rename: (id, title) => runMutation(() => contentAdminService.mediaUpdate(id, title)),
        remove: (id) => runMutation(() => contentAdminService.mediaRemove(id)),
        relations: async (id) => (await contentAdminService.mediaRelations(id)).items,
    }
}
