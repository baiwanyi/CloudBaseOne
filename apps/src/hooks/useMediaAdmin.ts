/**
 * 管理端媒体选择 Hook：以文件域端点提供图片列表与上传，映射为 MediaItem 供选择器消费。
 * 复用约定：列表与上传走 fileService 与 uploadFileToLibrary，列表查询键挂在 file-files 前缀下。
 * 关键约束：仅返回文件域已登记图片；写操作成功后失效 file-files 缓存。
 */
'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fileService, uploadFileToLibrary } from '@apps/services'
import type { MediaItem, FileItem, FileModule } from '@packages/contracts'

const PICKER_QUERY_KEY = ['file-files', 'picker', 'list'] as const

export interface UseMediaAdminOptions {
    readonly module?: FileModule
}

interface MutationResult {
    ok: boolean
    error: string | null
    /** 上传成功时返回服务端登记的文件记录，供调用方展示上传结果 */
    item?: FileItem
}

export interface UseMediaAdminResult {
    items: MediaItem[]
    isLoading: boolean
    error: string | null
    refresh: () => void
    upload: (file: File, onProgress?: (percent: number) => void) => Promise<MutationResult>
}

function toMediaItem(item: FileItem): MediaItem {
    return {
        id: item.id,
        fileKey: item.storagePath,
        url: item.fileUrl,
        mimeType: item.mimeType,
        sizeBytes: item.sizeBytes,
        width: 0,
        height: 0,
        title: item.fileName,
        uploadedBy: item.uploaderId,
        createdAt: item.createdAt,
    }
}

/** 管理端媒体列表与操作入口；可按业务模块归类上传文件 */
export function useMediaAdmin(options: UseMediaAdminOptions = {}): UseMediaAdminResult {
    const queryClient = useQueryClient()
    const module = options.module ?? 'attachment'
    const query = useQuery({
        queryKey: PICKER_QUERY_KEY,
        queryFn: ({ signal }) => fileService.list({ page: 1, pageSize: 100 }, { signal }),
        staleTime: 30_000,
    })

    const invalidate = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['file-files'] })
    }

    const runMutation = (task: () => Promise<FileItem>): Promise<MutationResult> =>
        task()
            .then(async (item) => {
                await invalidate()
                return { ok: true, error: null, item }
            })
            .catch((error: unknown) => ({
                ok: false,
                error: error instanceof Error && error.message.length > 0 ? error.message : '操作失败',
            }))

    return {
        items: (query.data?.items ?? []).map(toMediaItem),
        isLoading: query.isLoading,
        error: query.error instanceof Error ? query.error.message : null,
        refresh: () => void query.refetch(),
        upload: (file, onProgress) => runMutation(() => uploadFileToLibrary(file, { module, onProgress })),
    }
}
