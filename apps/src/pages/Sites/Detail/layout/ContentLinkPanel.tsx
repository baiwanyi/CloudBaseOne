/**
 * 内容关联面板：展示已关联文章/页面与候选内容，承载关联、单条生成、独立上传与取消关联。
 * 复用约定：数据与回调由 SiteDetailPage 注入，本组件无请求与业务状态；
 * 两组列表统一复用 @packages/components/DataTable 的列配置与空态。
 * 关键约束：非法 slug 与下架状态由后端返回并在行内展示；写操作进行中禁用按钮。
 */
'use client'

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
    const linkedIds = new Set(contents.map((item) => item.publicId))
    const available = candidates.filter(
        (item) => !linkedIds.has(item.publicId) && item.status === 'published' && item.visibility === 'public',
    )

    const linkedColumns: Column<SiteContentItem>[] = [
        {
            key: 'title',
            header: '标题',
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
        { key: 'mode', header: '类型 / 模式', render: (item) => `${item.contentType} / ${item.mode}` },
        { key: 'status', header: '状态', render: (item) => <Badge variant="outline">{item.status}</Badge> },
        { key: 'path', header: '路径', dataIndex: 'path' },
        {
            key: 'actions',
            header: '操作',
            className: 'w-80',
            render: (item) => (
                <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="outline" disabled={isPending} onClick={() => onRender(item.publicId)}>
                        {item.mode === 'upload' ? '恢复为模板生成' : '单条生成'}
                    </Button>
                    {item.contentType === 'page' && (
                        <Button
                            size="sm"
                            variant="outline"
                            disabled={isPending}
                            onClick={() => onUploadPage(item.publicId)}
                        >
                            独立上传
                        </Button>
                    )}
                    <Button size="sm" variant="ghost" disabled={isPending} onClick={() => onUnlink(item.publicId)}>
                        取消关联
                    </Button>
                </div>
            ),
        },
    ]

    const candidateColumns: Column<SiteContentCandidate>[] = [
        { key: 'title', header: '标题', dataIndex: 'title' },
        { key: 'contentType', header: '类型', dataIndex: 'contentType' },
        { key: 'slug', header: 'slug', dataIndex: 'slug' },
        {
            key: 'actions',
            header: '操作',
            className: 'w-28',
            render: (item) => (
                <Button size="sm" variant="outline" disabled={isPending} onClick={() => onLink(item.publicId)}>
                    关联
                </Button>
            ),
        },
    ]

    return (
        <div className="flex flex-col gap-6">
            {requiresIndexRefresh && (
                <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                    <span>文章增量生成已更新详情页，请重新生成站点以刷新首页与文章列表。</span>
                    <Button type="button" variant="ghost" size="sm" onClick={onClearIndexRefresh}>
                        知道了
                    </Button>
                </div>
            )}
            <div className="flex flex-col gap-2">
                <h3 className="text-base font-medium">已关联内容</h3>
                <DataTable columns={linkedColumns} data={contents} emptyText="尚未关联内容" />
            </div>
            <div className="flex flex-col gap-2">
                <h3 className="text-base font-medium">可关联内容（已发布公开）</h3>
                <DataTable columns={candidateColumns} data={available} emptyText="暂无可关联的已发布内容" />
            </div>
        </div>
    )
}
