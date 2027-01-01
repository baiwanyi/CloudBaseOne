/**
 * 文件上传 Hook：经共享上传核心完成预检、直传与登记，透传进度并在成功后刷新缓存。
 * 复用约定：上传细节由 @apps/services 的 uploadFileToLibrary 提供，本 Hook 只负责调用上传核心、刷新缓存与提示。
 * 关键约束：失败信息通过 toast 展示并回传 null；上传成功后失效 file-files 查询缓存。
 */
'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useTranslation } from '@apps/hooks'
import { uploadFileToLibrary } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { FileItem, FileModule } from '@packages/contracts'

export interface UseFileUploadResult {
    upload: (file: File, module: FileModule, onProgress?: (percent: number) => void) => Promise<FileItem | null>
}

export const useFileUpload = (): UseFileUploadResult => {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const upload = useCallback(
        async (file: File, module: FileModule, onProgress?: (percent: number) => void): Promise<FileItem | null> => {
            try {
                const item = await uploadFileToLibrary(file, { module, onProgress })
                await queryClient.invalidateQueries({ queryKey: ['file-files'] })
                toastSuccess(t('files.toast.uploaded', { name: item.fileName }))
                return item
            } catch (error) {
                const message =
                    error instanceof Error && error.message.length > 0 ? error.message : t('files.toast.uploadFailed')
                toastFailure(message)
                return null
            }
        },
        [queryClient, t],
    )
    return { upload }
}
