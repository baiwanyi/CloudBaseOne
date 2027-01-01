/**
 * 上传队列条目：以 Attachment 套件展示单个文件的图片缩略 / 文件图标、文件名、状态文案与上传进度。
 * 复用约定：条目结构取 @components/ui/attachment，缩略图经 @apps/hooks 的 useImageProcess 取压缩图。
 * 关键约束：waiting 归入 Attachment 的 idle 态，完成且为图片时展示 CDN 缩略，其余回落文件图标；
 * 失败态文案由套件按 data-state=error 自动变红，上传中经 AttachmentTitle 的 shimmer 呈现进行感。
 */
'use client'

import { IconFile } from '@tabler/icons-react'
import { useTranslation } from '@apps/hooks'
import { useImageProcess } from '@apps/hooks/useImageProcess'
import {
    Attachment,
    AttachmentContent,
    AttachmentDescription,
    AttachmentMedia,
    AttachmentTitle,
} from '@components/ui/attachment'
import { Progress } from '@components/ui/progress'
import type { UploadItem, UploadStatus } from '../hook/useFileUploadQueue'
import type { ReactElement } from 'react'

/** 上传状态到 i18n key 的映射 */
const UPLOAD_STATUS_KEY: Record<UploadStatus, string> = {
    waiting: 'files.status.waiting',
    uploading: 'files.status.uploading',
    done: 'files.status.done',
    error: 'files.status.error',
}

/** 上传状态到 Attachment 展示态的映射：waiting 归入 idle，其余一一对应 */
const ATTACHMENT_STATE_BY_STATUS: Record<UploadStatus, 'idle' | 'uploading' | 'done' | 'error'> = {
    waiting: 'idle',
    uploading: 'uploading',
    done: 'done',
    error: 'error',
}

interface UploadQueueItemProps {
    item: UploadItem
}

export function UploadQueueItem({ item }: UploadQueueItemProps): ReactElement {
    const { t } = useTranslation()
    const { apply: applyImageProcess } = useImageProcess()

    return (
        <Attachment state={ATTACHMENT_STATE_BY_STATUS[item.status]} className="w-full">
            <AttachmentMedia variant="image">
                {item.fileUrl !== null && item.mimeType !== null && item.mimeType.startsWith('image/') ? (
                    <img src={applyImageProcess(item.fileUrl, item.mimeType)} alt={item.fileName} />
                ) : (
                    <IconFile />
                )}
            </AttachmentMedia>
            <AttachmentContent>
                <AttachmentTitle>{item.fileName}</AttachmentTitle>
                <AttachmentDescription>
                    {item.status === 'uploading' ? `${item.progress}%` : t(UPLOAD_STATUS_KEY[item.status])}
                </AttachmentDescription>
                {item.status === 'uploading' && <Progress value={item.progress} className="w-full" />}
            </AttachmentContent>
        </Attachment>
    )
}
