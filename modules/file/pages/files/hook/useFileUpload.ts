/**
 * 文件上传 Hook：经共享上传核心完成图片预检、直传与登记，并在成功后刷新文件缓存。
 * 复用约定：上传细节由 modules/file/services/file-upload 提供，本 Hook 只管理加载态与 toast。
 * 关键约束：失败信息通过 toast 展示并回传 null；上传成功后失效 file-files 查询缓存。
 */
'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { useCloudBase } from '@apps/cloudbase'
import type { FileItem, FileModule } from '../../../file.contracts'
import { uploadFileToLibrary } from '../../../services/file-upload'

export interface UseFileUploadResult {
    upload: (file: File, module: FileModule) => Promise<FileItem | null>
    isUploading: boolean
}

export const useFileUpload = (): UseFileUploadResult => {
    const queryClient = useQueryClient()
    const { app } = useCloudBase()
    const [isUploading, setIsUploading] = useState(false)
    const upload = useCallback(
        async (file: File, module: FileModule): Promise<FileItem | null> => {
            setIsUploading(true)
            try {
                const item = await uploadFileToLibrary(file, app, { module })
                await queryClient.invalidateQueries({ queryKey: ['file-files'] })
                toast.success(`已上传 ${item.fileName}`)
                return item
            } catch (error) {
                const message = error instanceof Error && error.message.length > 0 ? error.message : '文件上传失败'
                toast.error(message)
                return null
            } finally {
                setIsUploading(false)
            }
        },
        [app, queryClient],
    )
    return { upload, isUploading }
}
