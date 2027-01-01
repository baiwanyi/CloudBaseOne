/**
 * 内容关联面板：展示已关联文章/页面与候选内容，承载关联、单条生成、独立上传与取消关联。
 * 复用约定：数据与回调由 SiteDetailPage 注入，本组件无请求与业务状态；
 * 两组列表统一复用 @packages/components/DataTable 的列配置与空态。
 * 关键约束：非法 slug 与下架状态由后端返回并在行内展示；写操作进行中禁用按钮。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { SiteContentCandidate, SiteContentItem } from '@packages/contracts'
import type { ReactElement } from 'react'

export interface ContentLinkPanelProps {
    contents: SiteContentItem[]
    candidates: SiteContentCandidate[]
    isPending: boolean
    requiresIndexRefresh: boolean
    onClearIndexRefresh: () => void
    onLink: (publicId: string) => void
    onUnlink: (publicId: string) => void
    onRender: (publicId: string) => void
    onUploadPage: (publicId: string) => void
}

export const ContentLinkPanel = ({
    contents,
    candidates,
    isPending,
    requiresIndexRefresh,
    onClearIndexRefresh,
    onLink,
    onUnlink,
    onRender,
    onUploadPage,
}: ContentLinkPanelProps): ReactElement => {
    const { t } = useTranslation()
    const linkedIds = new Set(contents.map((item) => item.publicId))
    const available = candidates.filter(
        (item) => !linkedIds.has(item.publicId) && item.status === 'published' && item.visibility === 'public',
    )

    const linkedColumns: Column<SiteContentItem>[] = [
        {
            key: 'title',
            header: t('common.title'),
            render: (item) => (
                <div>
                    <div>{item.title}</div>
                    <div className="text-xs text-muted-foreground">{item.publicId}</div>
                    {item.errorMessage !== null && (
                        <div className="text-xs text-destructive">
                            {item.errorCode}：{item.errorMessage}
                        </div>
                    )}
                </div>
            ),
        },
        { key: 'mode', header: t('sites.table.mode'), render: (item) => `${item.contentType} / ${item.mode}` },
        { key: 'status', header: t('common.status'), render: (item) => <Badge variant="outline">{item.status}</Badge> },
        { key: 'path', header: t('sites.table.path'), dataIndex: 'path' },
        {
            key: 'actions',
            header: t('common.operation'),
            className: 'w-80',
            render: (item) => (
                <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="outline" disabled={isPending} onClick={() => onRender(item.publicId)}>
                        {item.mode === 'upload' ? t('sites.action.restoreTemplate') : t('sites.action.generateSingle')}
                    </Button>
                    {item.contentType === 'page' && (
                        <Button
                            size="sm"
                            variant="outline"
                            disabled={isPending}
                            onClick={() => onUploadPage(item.publicId)}
                        >
                            {t('sites.action.uploadStandalone')}
                        </Button>
                    )}
                    <Button size="sm" variant="ghost" disabled={isPending} onClick={() => onUnlink(item.publicId)}>
                        {t('sites.action.unlink')}
                    </Button>
                </div>
            ),
        },
    ]

    const candidateColumns: Column<SiteContentCandidate>[] = [
        { key: 'title', header: t('common.title'), dataIndex: 'title' },
        { key: 'contentType', header: t('common.type'), dataIndex: 'contentType' },
        { key: 'slug', header: 'slug', dataIndex: 'slug' },
        {
            key: 'actions',
            header: t('common.operation'),
            className: 'w-28',
            render: (item) => (
                <Button size="sm" variant="outline" disabled={isPending} onClick={() => onLink(item.publicId)}>
                    {t('sites.action.link')}
                </Button>
            ),
        },
    ]

    return (
        <div className="flex flex-col gap-6">
            {requiresIndexRefresh && (
                <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                    <span>{t('sites.link.notice')}</span>
                    <Button type="button" variant="ghost" size="sm" onClick={onClearIndexRefresh}>
                        {t('sites.link.acknowledge')}
                    </Button>
                </div>
            )}
            <div className="flex flex-col gap-2">
                <h3 className="text-base font-medium">{t('sites.link.linked')}</h3>
                <DataTable columns={linkedColumns} data={contents} emptyText={t('sites.table.emptyLinked')} />
            </div>
            <div className="flex flex-col gap-2">
                <h3 className="text-base font-medium">{t('sites.link.available')}</h3>
                <DataTable columns={candidateColumns} data={available} emptyText={t('sites.table.emptyAvailable')} />
            </div>
        </div>
    )
}
