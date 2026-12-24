/**
 * 媒体库页面：上传文件到 CloudBase 云存储，登记记录并支持预览、改名、筛选与删除。
 * 复用约定：数据经 useMediaAdmin 管理，页面壳由 AppPage 提供，交互控件取自 shadcn。
 * 关键约束：单个文件限制 20MB；删除操作由服务端按数据库记录清理云端文件后再删记录。
 */
'use client'

import { useRef, useState, type ChangeEvent, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppContent, AppDescription, AppHeader, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@components/ui/alert-dialog'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import type { MediaItem } from '@packages/contracts'
import { useMediaAdmin } from '../hook/useMediaAdmin'

function formatSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
    return `${Math.max(1, Math.ceil(bytes / 1024))} KB`
}

export default function MediaPage(): ReactElement {
    const { t } = useTranslation()
    const [mimeFilter, setMimeFilter] = useState('')
    const [isUploading, setIsUploading] = useState(false)
    const [deletingId, setDeletingId] = useState<number | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const fileInput = useRef<HTMLInputElement | null>(null)
    const { items, isLoading, error, upload, rename, remove } = useMediaAdmin(mimeFilter)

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

    const handleRename = (item: MediaItem): void => {
        const title = window.prompt(t('media.renamePrompt'), item.title)
        if (title === null || title.trim() === '') return
        void rename(item.id, title.trim())
    }

    const handleDelete = async (): Promise<void> => {
        if (deletingId === null) return
        setActionError(null)
        const result = await remove(deletingId)
        if (!result.ok) setActionError(result.error)
        setDeletingId(null)
    }

    const handleFilterChange = (value: string | null): void => {
        if (value === null) return
        setMimeFilter(value === 'all' ? '' : value)
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('media.title')}</AppTitle>
                <AppDescription>{t('media.description')}</AppDescription>
            </AppHeader>
            <AppContent>
                {error && <p className="mb-4 text-sm text-destructive">{error}</p>}
                {actionError && <p className="mb-4 text-sm text-destructive">{actionError}</p>}
                <div className="mb-4 flex items-center justify-between">
                    <Select value={mimeFilter === '' ? 'all' : mimeFilter} onValueChange={handleFilterChange}>
                        <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">{t('media.filter.all')}</SelectItem>
                            <SelectItem value="image/">{t('media.filter.image')}</SelectItem>
                            <SelectItem value="video/">{t('media.filter.video')}</SelectItem>
                            <SelectItem value="application/">{t('media.filter.document')}</SelectItem>
                        </SelectContent>
                    </Select>
                    <div>
                        <Input
                            ref={fileInput}
                            type="file"
                            className="hidden"
                            onChange={(event) => void handleUpload(event)}
                        />
                        <Button disabled={isUploading} onClick={() => fileInput.current?.click()}>
                            {isUploading ? t('media.uploading') : t('media.action.upload')}
                        </Button>
                    </div>
                </div>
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
                        ) : items.length === 0 ? (
                            <p className="text-sm text-muted-foreground">{t('common.noData')}</p>
                        ) : (
                            <div className="grid grid-cols-4 gap-4">
                                {items.map((item) => (
                                    <Card key={item.id} className="overflow-hidden">
                                        <div className="flex h-32 items-center justify-center bg-muted">
                                            {item.mimeType.startsWith('image/') ? (
                                                <img src={item.url} alt={item.title} className="h-full w-full object-cover" />
                                            ) : (
                                                <span className="text-xs text-muted-foreground">{item.mimeType}</span>
                                            )}
                                        </div>
                                        <CardContent className="flex flex-col gap-2 p-3">
                                            <span className="truncate text-sm" title={item.title}>{item.title}</span>
                                            <span className="text-xs text-muted-foreground">{formatSize(item.sizeBytes)}</span>
                                            <div className="flex gap-2">
                                                <Button variant="outline" size="xs" onClick={() => handleRename(item)}>{t('common.edit')}</Button>
                                                <Button variant="destructive" size="xs" onClick={() => setDeletingId(item.id)}>{t('common.delete')}</Button>
                                            </div>
                                        </CardContent>
                                    </Card>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>

                <AlertDialog open={deletingId !== null} onOpenChange={(open) => { if (!open) setDeletingId(null) }}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>{t('common.delete')}</AlertDialogTitle>
                            <AlertDialogDescription>{t('media.deleteConfirm')}</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                            <AlertDialogAction onClick={() => void handleDelete()}>{t('common.confirm')}</AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </AppContent>
        </AppPage>
    )
}
