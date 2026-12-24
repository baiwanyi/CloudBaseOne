/**
 * 媒体库卡片网格：展示缩略图、大小、上传者与行内操作，处理加载和空态。
 * 复用约定：数据与回调由 MediaPage 经 props 注入，图片浏览参数由公共 Hook 预先转换后传入。
 * 关键约束：仅做展示与交互触发，不发起请求、不持有页面业务状态。
 */
'use client'

import { useTranslation } from '@apps/hooks/useTranslation'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import type { MediaItem } from '@packages/contracts'
import type { ReactElement } from 'react'

interface MediaGridProps {
    list: MediaItem[]
    isLoading: boolean
    applyImageProcess: (url: string, mimeType?: string) => string
    onShowRelations: (item: MediaItem) => void
    onEdit: (item: MediaItem) => void
    onDelete: (item: MediaItem) => void
}

function formatSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
    return `${Math.max(1, Math.ceil(bytes / 1024))} KB`
}

export function MediaGrid({
    list,
    isLoading,
    applyImageProcess,
    onShowRelations,
    onEdit,
    onDelete,
}: MediaGridProps): ReactElement {
    const { t } = useTranslation()

    return (
        <Card>
            <CardHeader><CardTitle>{t('media.title')}</CardTitle></CardHeader>
            <CardContent>
                {isLoading ? (
                    <div className="grid grid-cols-4 gap-4">
                        <Skeleton className="h-40" />
                        <Skeleton className="h-40" />
                        <Skeleton className="h-40" />
                        <Skeleton className="h-40" />
                    </div>
                ) : list.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('common.noData')}</p>
                ) : (
                    <div className="grid grid-cols-4 gap-4">
                        {list.map((item) => (
                            <Card key={item.id} className="overflow-hidden">
                                <div className="flex h-32 items-center justify-center bg-muted">
                                    {item.mimeType.startsWith('image/') ? (
                                        <img src={applyImageProcess(item.url, item.mimeType)} alt={item.title} className="h-full w-full object-cover" />
                                    ) : (
                                        <span className="text-xs text-muted-foreground">{item.mimeType}</span>
                                    )}
                                </div>
                                <CardContent className="flex flex-col gap-2 p-3">
                                    <span className="truncate text-sm" title={item.title}>{item.title}</span>
                                    <span className="text-xs text-muted-foreground">{formatSize(item.sizeBytes)}</span>
                                    {item.uploadedBy && (
                                        <span className="truncate text-xs text-muted-foreground" title={item.uploadedBy}>
                                            {t('media.uploadedBy')}: {item.uploadedBy}
                                        </span>
                                    )}
                                    <div className="flex gap-2">
                                        <Button variant="outline" size="xs" onClick={() => onShowRelations(item)}>{t('media.relations')}</Button>
                                        <Button variant="outline" size="xs" onClick={() => onEdit(item)}>{t('common.edit')}</Button>
                                        <Button variant="destructive" size="xs" onClick={() => onDelete(item)}>{t('common.delete')}</Button>
                                    </div>
                                </CardContent>
                            </Card>
                        ))}
                    </div>
                )}
            </CardContent>
        </Card>
    )
}
