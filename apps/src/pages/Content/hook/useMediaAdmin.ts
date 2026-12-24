/**
 * 管理端媒体 Hook：用 TanStack Query 管理媒体列表，并封装云存储上传与媒体元数据操作。
 * 复用约定：列表与写操作走统一内容服务，上传走 CloudBase 当前推荐的 storage.from() 接口。
 * 关键约束：单个文件限制 20MB；上传成功后才登记数据库记录，删除由服务端清理云端文件。
 */
'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCloudBase } from '@apps/cloudbase'
import { contentAdminService } from '@apps/services'
import { OPTIONS_TENANT_ID } from '@apps/utils'
import { MEDIA_STORAGE_BUCKET } from '@packages/contracts'
import type { MediaItem } from '@packages/contracts'

const LIST_KEY = ['content', 'admin', 'media'] as const
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

interface MutationResult {
    ok: boolean
    error: string | null
}

interface ImageSize {
    width: number
    height: number
}

function buildCloudPath(file: File): string {
    const now = new Date()
    const month = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`
    const name = file.name.normalize('NFKC').replace(/[^\w.\-\u4e00-\u9fa5]/gu, '_').slice(-80)
    return `${OPTIONS_TENANT_ID}/${month}/${crypto.randomUUID()}-${name}`
}

function readImageSize(file: File): Promise<ImageSize> {
    if (!file.type.startsWith('image/')) return Promise.resolve({ width: 0, height: 0 })
    return new Promise((resolve) => {
        const objectUrl = URL.createObjectURL(file)
        const image = new Image()
        image.onload = (): void => {
            const size = { width: image.naturalWidth, height: image.naturalHeight }
            URL.revokeObjectURL(objectUrl)
            resolve(size)
        }
        image.onerror = (): void => {
            URL.revokeObjectURL(objectUrl)
            resolve({ width: 0, height: 0 })
        }
        image.src = objectUrl
    })
}

export function useMediaAdmin(mimeType = ''): {
    items: MediaItem[]
    isLoading: boolean
    error: string | null
    refresh: () => void
    upload: (file: File) => Promise<MutationResult>
    rename: (id: number, title: string) => Promise<MutationResult>
    remove: (id: number) => Promise<MutationResult>
} {
    const queryClient = useQueryClient()
    const { app } = useCloudBase()
    const query = useQuery({
        queryKey: [...LIST_KEY, mimeType || 'all', 'list'],
        queryFn: ({ signal }) => contentAdminService.mediaList(100, 0, mimeType, { signal }),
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

    const upload = (file: File): Promise<MutationResult> => runMutation(async () => {
        if (file.size > MAX_UPLOAD_BYTES) throw new Error('单个文件不能超过 20MB')
        const storage = app.storage
        if (storage === null || storage === undefined) throw new Error('CloudBase 云存储未初始化')
        const cloudPath = buildCloudPath(file)
        const uploadResult = await storage.from(MEDIA_STORAGE_BUCKET).upload(cloudPath, file, {
            contentType: file.type || 'application/octet-stream',
        })
        if (uploadResult.error !== null) throw new Error(uploadResult.error.message)
        if (uploadResult.data === null) throw new Error('云存储上传未返回文件路径')
        const size = await readImageSize(file)
        await contentAdminService.mediaRegister({
            fileKey: uploadResult.data.path,
            url: '',
            mimeType: file.type || 'application/octet-stream',
            sizeBytes: file.size,
            width: size.width,
            height: size.height,
            title: file.name,
        })
    })

    return {
        items: query.data?.items ?? [],
        isLoading: query.isLoading,
        error: query.error ? '获取媒体列表失败' : null,
        refresh: () => void query.refetch(),
        upload,
        rename: (id, title) => runMutation(() => contentAdminService.mediaUpdate(id, title)),
        remove: (id) => runMutation(() => contentAdminService.mediaRemove(id)),
    }
}
