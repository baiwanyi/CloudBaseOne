/**
 * 媒体库筛选与分页栏：位于页头 AppMenu，提供 MIME 筛选与分页切换。
 * 复用约定：数据与回调由 MediaPage 经 props 注入，上传入口由页头 AppAction 承载。
 * 关键约束：仅负责交互触发，不持有请求状态或页面业务状态。
 */
'use client'

import { useTranslation } from '@apps/hooks/useTranslation'
import { AppMenu } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { MediaFilter } from '../Media.types'
import type { ReactElement } from 'react'

const MIME_FILTER_LABELS: Readonly<Record<MediaFilter, string>> = {
    all: 'media.filter.all',
    'image/': 'media.filter.image',
    'video/': 'media.filter.video',
    'application/': 'media.filter.document',
}

interface MediaActionBarProps {
    mimeFilter: MediaFilter
    onFilterChange: (filter: MediaFilter) => void
    page: number
    totalPages: number
    onPageChange: (page: number) => void
}

export function MediaActionBar({
    mimeFilter,
    onFilterChange,
    page,
    totalPages,
    onPageChange,
}: MediaActionBarProps): ReactElement {
    const { t } = useTranslation()

    const handleFilterChange = (value: string | null): void => {
        if (value === null) return
        onFilterChange(value === 'all' ? 'all' : value as MediaFilter)
    }

    return (
        <AppMenu className="justify-between">
            <Select value={mimeFilter} onValueChange={handleFilterChange}>
                <SelectTrigger className="w-40">
                    <SelectValue>{t(MIME_FILTER_LABELS[mimeFilter])}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {Object.entries(MIME_FILTER_LABELS).map(([value, key]) => (
                        <SelectItem key={value} value={value}>{t(key)}</SelectItem>
                    ))}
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
            </div>
        </AppMenu>
    )
}
