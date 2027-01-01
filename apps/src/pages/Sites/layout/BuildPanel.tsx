/**
 * 生成与发布面板：触发全站生成并预览，展示生成历史与失败补偿状态，支持历史回滚。
 * 复用约定：数据与回调由 SiteDetailPage 注入，预览弹窗由 PreviewDialog 单独承载；
 * 生成历史列表复用 @packages/components/DataTable 的列配置与空态。
 * 关键约束：失败需区分 failed 与 needs_manual_recovery；仅历史 published/superseded 版本允许回滚。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { SiteBuildItem } from '@packages/contracts'
import type { ReactElement } from 'react'

export interface BuildPanelProps {
    builds: SiteBuildItem[]
    isPending: boolean
    onGeneratePreview: () => void
    onPublish: (buildId?: number) => void
    onRollback: (buildId: number) => void
}

export const BuildPanel = ({
    builds,
    isPending,
    onGeneratePreview,
    onPublish,
    onRollback,
}: BuildPanelProps): ReactElement => {
    const { t } = useTranslation()
    const columns: Column<SiteBuildItem>[] = [
        { key: 'id', header: t('common.version'), render: (item) => `#${item.id}` },
        {
            key: 'status',
            header: t('common.status'),
            render: (item) => (
                <>
                    <Badge variant={item.status === 'published' ? 'secondary' : 'outline'}>{item.status}</Badge>
                    {item.errorMessage !== null && (
                        <div className="text-xs text-destructive">
                            {item.errorCode}：{item.errorMessage}
                        </div>
                    )}
                </>
            ),
        },
        {
            key: 'source',
            header: t('sites.build.table.source'),
            render: (item) => `${item.source}${item.sourceBuildId === null ? '' : ` #${item.sourceBuildId}`}`,
        },
        { key: 'pageCount', header: t('sites.build.table.pageCount'), dataIndex: 'pageCount' },
        { key: 'createdAt', header: t('common.createdAt'), dataIndex: 'createdAt' },
        {
            key: 'actions',
            header: t('common.operation'),
            className: 'w-56',
            render: (item) => (
                <div className="flex items-center gap-2">
                    {item.status === 'previewed' && (
                        <Button size="sm" variant="outline" disabled={isPending} onClick={() => onPublish(item.id)}>
                            {t('sites.action.directPublish')}
                        </Button>
                    )}
                    {['published', 'superseded'].includes(item.status) && (
                        <Button size="sm" variant="ghost" disabled={isPending} onClick={() => onRollback(item.id)}>
                            {t('sites.action.rollback')}
                        </Button>
                    )}
                </div>
            ),
        },
    ]

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
                <Button type="button" disabled={isPending} onClick={onGeneratePreview}>
                    {t('sites.action.generatePreview')}
                </Button>
                <span className="text-xs text-muted-foreground">{t('sites.build.description')}</span>
            </div>
            <DataTable columns={columns} data={builds} emptyText={t('sites.build.empty')} />
        </div>
    )
}
