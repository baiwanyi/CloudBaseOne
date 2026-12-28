/**
 * 媒体选择器：统一提供上传新素材与从文件库选择两种入口，回传 MediaItem。
 * 复用约定：列表与上传经 @apps/hooks 的 useMediaAdmin（底层走文件域端点），图片浏览参数经 useImageProcess，弹窗与按钮复用 shadcn。
 * 关键约束：仅展示 5 类白名单图片与 3 类视频；上传由文件域服务端核验并登记，点击条目回传长期 CDN 链接。
 */
'use client'

import { useRef, useState, type ChangeEvent, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { useUploadPolicy } from '@apps/hooks/useFileModules'
import { useImageProcess } from '@apps/hooks/useImageProcess'
import { useMediaAdmin } from '@apps/hooks/useMediaAdmin'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { ALLOWED_MEDIA_MIMES } from '@packages/contracts'
import type { FileModule, MediaItem } from '@packages/contracts'

interface MediaPickerDialogProps {
    open: boolean
    module?: FileModule
    onOpenChange: (open: boolean) => void
    onSelect: (item: MediaItem) => void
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
    const [isUploading, setIsUploading] = useState(false)
    const [actionError, setActionError] = useState<string | null>(null)
    const fileInput = useRef<HTMLInputElement | null>(null)

    const handleUpload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
        const file = event.target.files?.[0]
        if (file === undefined) return
        setActionError(null)
        setIsUploading(true)
        const result = await upload(file)
        if (!result.ok) setActionError(result.error)
        event.target.value = ''
        setIsUploading(false)
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-3xl">
                <DialogHeader>
                    <DialogTitle>{t('media.picker.title')}</DialogTitle>
                </DialogHeader>
                <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-sm text-muted-foreground">{t('media.picker.description')}</span>
                    <div className="flex items-center gap-2">
                        <Input
                            ref={fileInput}
                            type="file"
                            accept={mediaMimes.join(',')}
                            className="hidden"
                            onChange={(event) => void handleUpload(event)}
                        />
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={isUploading}
                            onClick={() => fileInput.current?.click()}
                        >
                            {isUploading ? t('media.uploading') : t('media.action.upload')}
                        </Button>
                        <Button variant="outline" size="sm" onClick={refresh}>
                            {t('common.refresh')}
                        </Button>
                    </div>
                </div>
                {error && <p className="text-sm text-destructive">{error}</p>}
                {actionError && <p className="text-sm text-destructive">{actionError}</p>}
                {isLoading ? (
                    <div className="grid grid-cols-3 gap-3">
                        <Skeleton className="h-28" />
                        <Skeleton className="h-28" />
                        <Skeleton className="h-28" />
                    </div>
                ) : (
                    <div className="grid max-h-96 grid-cols-3 gap-3 overflow-y-auto">
                        {items.map((item) => (
                            <Button
                                key={item.id}
                                type="button"
                                variant="outline"
                                className="flex h-auto flex-col gap-2 p-2"
                                onClick={() => onSelect(item)}
                            >
                                {item.mimeType.startsWith('video/') ? (
                                    <video
                                        src={item.url}
                                        muted
                                        preload="metadata"
                                        className="h-20 w-full rounded object-cover"
                                    />
                                ) : (
                                    <img
                                        src={applyImageProcess(item.url, item.mimeType)}
                                        alt={item.title}
                                        className="h-20 w-full rounded object-cover"
                                    />
                                )}
                                <span className="w-full truncate text-xs">{item.title}</span>
                            </Button>
                        ))}
                    </div>
                )}
            </DialogContent>
        </Dialog>
    )
}
