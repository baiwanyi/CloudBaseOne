/**
 * 媒体选择器：从已登记的图片库中选择文件，为富文本编辑器提供图片来源。
 * 复用约定：数据经 useMediaAdmin 读取，弹窗与按钮复用 shadcn 组件，不自行发起请求。
 * 关键约束：只展示图片 MIME 类型；点击条目回传服务端签发的短期访问链接。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Skeleton } from '@components/ui/skeleton'
import type { MediaItem } from '@packages/contracts'
import type { ReactElement } from 'react'
import { useMediaAdmin } from '../hook/useMediaAdmin'

interface MediaPickerDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    onSelect: (item: MediaItem) => void
}

export function MediaPickerDialog({ open, onOpenChange, onSelect }: MediaPickerDialogProps): ReactElement {
    const { items, isLoading, error, refresh } = useMediaAdmin('image/')
    const { t } = useTranslation()

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-3xl">
                <DialogHeader>
                    <DialogTitle>{t('media.picker.title')}</DialogTitle>
                </DialogHeader>
                <div className="mb-2 flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">{t('media.picker.description')}</span>
                    <Button variant="outline" size="sm" onClick={refresh}>{t('common.refresh')}</Button>
                </div>
                {error && <p className="text-sm text-destructive">{error}</p>}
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
                                <img src={item.url} alt={item.title} className="h-20 w-full rounded object-cover" />
                                <span className="w-full truncate text-xs">{item.title}</span>
                            </Button>
                        ))}
                    </div>
                )}
            </DialogContent>
        </Dialog>
    )
}
