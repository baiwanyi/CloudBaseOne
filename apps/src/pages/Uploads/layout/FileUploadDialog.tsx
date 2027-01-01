/**
 * 文件上传弹窗：提供拖拽与点击选择文件的入口，逐项展示等待、上传进度条、完成与失败状态。
 * 复用约定：上传经 @apps/hooks 的 useFileUpload，队列状态由 hook/useFileUploadQueue 管理；可上传类型与大小上限取 useUploadPolicy 的模块策略；
 * 弹窗复用 @packages/components/Dialog（页脚关闭由弹窗自带关闭按钮承担），拖拽区与队列条目复用 ../block 的 UploadDropZone / UploadQueueItem。
 * 关键约束：仅按模块策略生成 accept 与提示，不做前端类型过滤，文件内容由上传核心按魔数校验并 toast 失败原因；
 * 上传按队列顺序执行；关闭弹窗时若无进行中任务则清空本次记录，进行中任务保留进度并在完成后继续刷新文件列表。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation, useUploadPolicy } from '@apps/hooks'
import { Dialog } from '@packages/components/Dialog'
import { ALLOWED_UPLOAD_MIMES, type FileModule } from '@packages/contracts'
import { formatFileSize } from '@packages/shared-utils/format'
import { UploadDropZone } from '../block/UploadDropZone'
import { UploadQueueItem } from '../block/UploadQueueItem'
import { useFileUpload } from '../hook/useFileUpload'
import { useFileUploadQueue } from '../hook/useFileUploadQueue'

export interface FileUploadDialogProps {
    open: boolean
    module: FileModule
    onOpenChange: (open: boolean) => void
}

export function FileUploadDialog({ open, module, onOpenChange }: FileUploadDialogProps): ReactElement {
    const { t } = useTranslation()
    const { upload } = useFileUpload()
    const { policy } = useUploadPolicy(module)
    const { items, enqueueFiles, clearWhenIdle } = useFileUploadQueue(module, upload)

    const handleOpenChange = (nextOpen: boolean): void => {
        if (!nextOpen) {
            clearWhenIdle()
        }
        onOpenChange(nextOpen)
    }

    const accept = (policy?.allowedMimes ?? ALLOWED_UPLOAD_MIMES).join(',')
    const hint =
        policy === null
            ? t('files.dropzone.hint.fallback')
            : t('files.dropzone.hint', {
                  extensions: policy.allowedExtensions.map((extension) => extension.toUpperCase()).join(' / '),
                  maxSize: formatFileSize(policy.maxBytes),
              })

    return (
        <Dialog
            open={open}
            onOpenChange={handleOpenChange}
            title={t('media.action.upload')}
            description={t('files.dialog.description')}
            showFooter={false}
        >
            <UploadDropZone accept={accept} hint={hint} onFiles={enqueueFiles} />
            {items.length > 0 && (
                <div className="mt-3 flex max-h-60 flex-col gap-2 overflow-y-auto">
                    {items.map((item) => (
                        <UploadQueueItem key={item.id} item={item} />
                    ))}
                </div>
            )}
        </Dialog>
    )
}
