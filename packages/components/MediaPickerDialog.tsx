/**
 * 媒体选择器：统一提供上传新素材与从文件库选择两种入口，回传 MediaItem。
 * 复用约定：列表与上传经 @apps/hooks 的 useMediaAdmin（底层走文件域端点），图片浏览参数经 useImageProcess；
 * 弹窗复用 ./Dialog 统一组件（上传操作经底部 onConfirm 触发文件选择，上传中经 isLoading 呈现加载态），媒体条目与上传占位经 @components/ui/attachment（media 走 variant="image"），
 * 直传进度经 @components/ui/progress 的 Progress 展示，列表加载占位复用 ./Loading，错误提示复用 ./Alert；
 * 上传会话状态收敛于内部 useMediaUpload，网格条目由内部 MediaGridItem 承载。
 * 关键约束：仅展示 5 类白名单图片与 3 类视频；上传由文件域服务端核验并登记，点击条目回传长期 CDN 链接；
 * 上传中在网格首位展示 state="uploading" 占位与直传进度，登记成功切到 done 展示图片，列表刷新出新文件后移除占位。
 */
'use client'

import { useRef, useState, type ChangeEvent, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { useUploadPolicy } from '@apps/hooks/useFileModules'
import { useImageProcess } from '@apps/hooks/useImageProcess'
import { useMediaAdmin, type UseMediaAdminResult } from '@apps/hooks/useMediaAdmin'
import {
    Attachment,
    AttachmentContent,
    AttachmentDescription,
    AttachmentMedia,
    AttachmentTrigger,
} from '@components/ui/attachment'
import { Input } from '@components/ui/input'
import { Progress } from '@components/ui/progress'
import { Spinner } from '@components/ui/spinner'
import { ALLOWED_MEDIA_MIMES } from '@packages/contracts'
import type { FileItem, FileModule, MediaItem } from '@packages/contracts'
import { formatFileSize } from '@packages/shared-utils/format'
import { Alert } from './Alert'
import { Dialog } from './Dialog'
import { Loading } from './Loading'

interface MediaPickerDialogProps {
    open: boolean
    module?: FileModule
    onOpenChange: (open: boolean) => void
    onSelect: (item: MediaItem) => void
}

interface MediaUploadSession {
    /** 进行中的上传：sizeBytes 为文件体积（B），progress 为 0-100 直传进度 */
    uploadingFile: { sizeBytes: number; progress: number } | null
    /** 上传成功后新登记的文件记录：供占位卡切到 done 态展示图片 */
    uploadedItem: FileItem | null
    /** 媒体条目的像素尺寸：以条目 id 为键，在图片 / 视频元数据加载后记录（列表接口不返回宽高） */
    mediaDimensions: Record<number, string>
    /** 上传等操作的失败文案；列表读取错误由调用方经 error 优先展示 */
    actionError: string | null
    handleUpload: (event: ChangeEvent<HTMLInputElement>) => Promise<void>
    handleImageLoad: (item: MediaItem, image: HTMLImageElement) => void
    handleVideoLoad: (item: MediaItem, video: HTMLVideoElement) => void
    /** 弹窗关闭时重置上传会话与尺寸缓存 */
    reset: () => void
    isUploading: boolean
    /** 占位卡是否仍在展示：上传成功后列表刷新出新文件，占位随之移除避免重复 */
    shouldShowPlaceholder: boolean
}

/** 上传会话状态机：维护单文件上传的进度、登记结果、尺寸缓存与占位推导 */
function useMediaUpload(upload: UseMediaAdminResult['upload'], items: MediaItem[]): MediaUploadSession {
    const [uploadingFile, setUploadingFile] = useState<{ sizeBytes: number; progress: number } | null>(null)
    const [uploadedItem, setUploadedItem] = useState<FileItem | null>(null)
    const [mediaDimensions, setMediaDimensions] = useState<Record<number, string>>({})
    const [actionError, setActionError] = useState<string | null>(null)

    const handleUpload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
        const file = event.target.files?.[0]
        if (file === undefined) return
        setActionError(null)
        setUploadingFile({ sizeBytes: file.size, progress: 0 })
        setUploadedItem(null)
        const result = await upload(file, (percent) => {
            setUploadingFile((prev) => (prev === null ? prev : { ...prev, progress: percent }))
        })
        if (result.ok && result.item !== undefined) {
            setUploadedItem(result.item)
        } else {
            setUploadingFile(null)
            if (!result.ok) setActionError(result.error)
        }
        event.target.value = ''
    }

    const handleImageLoad = (item: MediaItem, image: HTMLImageElement): void => {
        if (image.naturalWidth <= 0) return
        setMediaDimensions((prev) => ({ ...prev, [item.id]: `${image.naturalWidth}×${image.naturalHeight}` }))
    }

    const handleVideoLoad = (item: MediaItem, video: HTMLVideoElement): void => {
        if (video.videoWidth <= 0) return
        setMediaDimensions((prev) => ({ ...prev, [item.id]: `${video.videoWidth}×${video.videoHeight}` }))
    }

    const reset = (): void => {
        setUploadingFile(null)
        setUploadedItem(null)
        setMediaDimensions({})
    }

    const isUploadedItemInList = uploadedItem !== null && items.some((item) => item.id === uploadedItem.id)
    const isUploading = uploadingFile !== null && uploadedItem === null
    const shouldShowPlaceholder = uploadingFile !== null && !isUploadedItemInList

    return {
        uploadingFile,
        uploadedItem,
        mediaDimensions,
        actionError,
        handleUpload,
        handleImageLoad,
        handleVideoLoad,
        reset,
        isUploading,
        shouldShowPlaceholder,
    }
}

interface MediaGridItemProps {
    item: MediaItem
    /** 图片 / 视频元数据加载后记录的像素尺寸，未加载完成时省略 */
    dimension?: string
    onSelect: (item: MediaItem) => void
    onImageLoad: (item: MediaItem, image: HTMLImageElement) => void
    onVideoLoad: (item: MediaItem, video: HTMLVideoElement) => void
}

/** 网格条目：按类型渲染视频 / 图片并展示尺寸与大小，点击整卡回传 MediaItem */
function MediaGridItem({ item, dimension, onSelect, onImageLoad, onVideoLoad }: MediaGridItemProps): ReactElement {
    const { apply: applyImageProcess } = useImageProcess()

    return (
        <Attachment orientation="vertical" className="has-data-[slot=attachment-content]:w-full">
            <AttachmentMedia variant="image">
                {item.mimeType.startsWith('video/') ? (
                    <video
                        src={item.url}
                        muted
                        preload="metadata"
                        className="h-full w-full object-cover"
                        onLoadedMetadata={(event) => onVideoLoad(item, event.currentTarget)}
                    />
                ) : (
                    <img
                        src={applyImageProcess(item.url, item.mimeType)}
                        alt={item.title}
                        onLoad={(event) => onImageLoad(item, event.currentTarget)}
                    />
                )}
            </AttachmentMedia>
            <AttachmentContent>
                <AttachmentDescription>
                    {dimension !== undefined && `${dimension} · `}
                    {formatFileSize(item.sizeBytes)}
                </AttachmentDescription>
            </AttachmentContent>
            <AttachmentTrigger onClick={() => onSelect(item)} aria-label={item.title} />
        </Attachment>
    )
}

/** 上传并选择的媒体弹窗：供 useMediaPicker 与内容编辑器共用 */
export function MediaPickerDialog({ open, module, onOpenChange, onSelect }: MediaPickerDialogProps): ReactElement {
    const { items, isLoading, error, refresh, upload } = useMediaAdmin(module === undefined ? {} : { module })
    const { policy } = useUploadPolicy(module)
    const mediaMimes = (policy?.allowedMimes ?? ALLOWED_MEDIA_MIMES).filter((item) =>
        (ALLOWED_MEDIA_MIMES as readonly string[]).includes(item),
    )
    const { apply: applyImageProcess } = useImageProcess()
    const { t } = useTranslation()
    const {
        uploadingFile,
        uploadedItem,
        mediaDimensions,
        actionError,
        handleUpload,
        handleImageLoad,
        handleVideoLoad,
        reset,
        isUploading,
        shouldShowPlaceholder,
    } = useMediaUpload(upload, items)
    const fileInput = useRef<HTMLInputElement | null>(null)

    /** 错误提示：优先展示列表读取失败，其次展示上传等操作失败 */
    const alertMessage = error ?? actionError

    const handleOpenChange = (nextOpen: boolean): void => {
        if (!nextOpen) {
            reset()
        } else {
            // 每次打开弹窗强制刷新列表，保证看到最新文件（替代原先常驻的手动刷新按钮）
            refresh()
        }
        onOpenChange(nextOpen)
    }

    return (
        <Dialog
            open={open}
            onOpenChange={handleOpenChange}
            title={t('media.picker.title')}
            size="full"
            onConfirm={() => fileInput.current?.click()}
            confirmLabel={t('media.action.upload')}
            isLoading={isUploading}
        >
            <Input
                ref={fileInput}
                type="file"
                accept={mediaMimes.join(',')}
                className="hidden"
                onChange={(event) => void handleUpload(event)}
            />
            {alertMessage !== null && <Alert title={alertMessage} variant="destructive" />}
            {isLoading ? (
                <Loading className="min-h-0 h-64" />
            ) : (
                <div className="grid grid-cols-6 gap-2 overflow-y-auto">
                    {uploadingFile !== null && shouldShowPlaceholder && (
                        <Attachment
                            orientation="vertical"
                            state={uploadedItem === null ? 'uploading' : 'done'}
                            className="has-data-[slot=attachment-content]:w-full"
                        >
                            <AttachmentMedia variant="image">
                                {uploadedItem === null ? (
                                    <Spinner />
                                ) : (
                                    <img
                                        src={applyImageProcess(uploadedItem.fileUrl, uploadedItem.mimeType)}
                                        alt={uploadedItem.fileName}
                                    />
                                )}
                            </AttachmentMedia>
                            <AttachmentContent>
                                <AttachmentDescription>
                                    {uploadedItem === null
                                        ? `${uploadingFile.progress}%`
                                        : `${t('media.uploadSuccess')} · ${formatFileSize(uploadedItem.sizeBytes)}`}
                                </AttachmentDescription>
                                {uploadedItem === null && (
                                    <Progress value={uploadingFile.progress} className="w-full" />
                                )}
                            </AttachmentContent>
                        </Attachment>
                    )}
                    {items.map((item) => (
                        <MediaGridItem
                            key={item.id}
                            item={item}
                            dimension={mediaDimensions[item.id]}
                            onSelect={onSelect}
                            onImageLoad={handleImageLoad}
                            onVideoLoad={handleVideoLoad}
                        />
                    ))}
                </div>
            )}
        </Dialog>
    )
}
