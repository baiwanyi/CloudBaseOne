/**
 * 媒体库操作栏：提供 MIME 筛选、图片上传与分页切换。
 * 复用约定：数据与回调由 MediaPage 经 props 注入，上传 accept 与服务端 5 类图片白名单一致。
 * 关键约束：仅负责交互触发，不持有请求状态或页面业务状态。
 */
'use client'

import { useRef, type ChangeEvent, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks/useTranslation'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { ALLOWED_IMAGE_MIMES } from '@packages/contracts'
import type { MediaFilter } from '../Media.types'

interface MediaActionBarProps {
    mimeFilter: MediaFilter
    onFilterChange: (filter: MediaFilter) => void
    onUpload: (file: File) => void
    isUploading: boolean
    page: number
    totalPages: number
    onPageChange: (page: number) => void
}

export function MediaActionBar({
    mimeFilter,
    onFilterChange,
    onUpload,
    isUploading,
    page,
    totalPages,
    onPageChange,
}: MediaActionBarProps): ReactElement {
    const { t } = useTranslation()
    const fileInput = useRef<HTMLInputElement | null>(null)

    const handleFilterChange = (value: string | null): void => {
        if (value === null) return
        onFilterChange(value === 'all' ? 'all' : value as MediaFilter)
    }

    const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
        const file = event.target.files?.[0]
        if (file !== undefined) onUpload(file)
        event.target.value = ''
    }

    return (
        <div className="mb-4 flex items-center justify-between gap-3">
            <Select value={mimeFilter} onValueChange={handleFilterChange}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                    <SelectItem value="all">{t('media.filter.all')}</SelectItem>
                    <SelectItem value="image/">{t('media.filter.image')}</SelectItem>
                    <SelectItem value="video/">{t('media.filter.video')}</SelectItem>
                    <SelectItem value="application/">{t('media.filter.document')}</SelectItem>
                </SelectContent>
            </Select>
            <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
                    {t('media.pagePrev')}
                </Button>
                <span className="text-xs text-muted-foreground">{page} / {totalPages}</span>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
                    {t('media.pageNext')}
                </Button>
                <Input
                    ref={fileInput}
                    type="file"
                    accept={ALLOWED_IMAGE_MIMES.join(',')}
                    className="hidden"
                    onChange={handleFileChange}
                />
                <Button disabled={isUploading} onClick={() => fileInput.current?.click()}>
                    {isUploading ? t('media.uploading') : t('media.action.upload')}
                </Button>
            </div>
        </div>
    )
}
