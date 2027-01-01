/**
 * 文件详情内容：展示文件元数据与业务引用列表。
 * 复用约定：详情与模块标签由 FileDetailDialog 注入，大小与时间经模块格式化工具展示；
 * 引用列表作为文件内内部组件渲染，不对外导出，表格复用 @packages/components/DataTable。
 * 关键约束：无业务状态；引用列表为空时展示空态，引用来源只读展示；长文本通过 break-all 与 min-w-0 防止撑破布局。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { FileDetail, FileRelationItem } from '@packages/contracts'
import { formatFileSize, formatFileTime } from '@packages/shared-utils/format'
import type { ReactElement } from 'react'

interface FileRelationsTableProps {
    relations: readonly FileRelationItem[]
}

function FileRelationsTable({ relations }: FileRelationsTableProps): ReactElement {
    const { t } = useTranslation()
    const columns: Column<FileRelationItem>[] = [
        { key: 'refType', header: t('files.column.refType'), dataIndex: 'refType', className: 'font-mono text-xs' },
        { key: 'refId', header: t('files.column.refId'), dataIndex: 'refId' },
        { key: 'refField', header: t('files.column.refField'), dataIndex: 'refField', className: 'font-mono text-xs' },
        {
            key: 'createdAt',
            header: t('files.createdAt'),
            className: 'whitespace-nowrap text-xs',
            render: (relation) => formatFileTime(relation.createdAt),
        },
    ]

    return (
        <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">{t('files.detail.relations', { count: relations.length })}</p>
            <DataTable columns={columns} data={relations} emptyText={t('files.detail.relationsEmpty')} />
        </div>
    )
}

export interface FileDetailContentProps {
    detail: FileDetail
    moduleLabels: ReadonlyMap<string, string>
}

export function FileDetailContent({ detail, moduleLabels }: FileDetailContentProps): ReactElement {
    const { t } = useTranslation()
    return (
        <div className="flex flex-col gap-4">
            <div className="grid gap-2 text-sm break-all *:min-w-0 md:grid-cols-2">
                <span>
                    {t('files.detail.fileId')}：{detail.id}
                </span>
                <span>
                    {t('files.detail.module')}：{moduleLabels.get(detail.module) ?? detail.module}
                </span>
                <span>
                    {t('files.detail.type')}：{detail.mimeType}
                </span>
                <span>
                    {t('files.detail.size')}：{formatFileSize(detail.sizeBytes)}
                </span>
                <span>
                    {t('files.uploader')}：{detail.uploaderId ?? '-'}
                </span>
                <span>MD5：{detail.md5 ?? '-'}</span>
                <span>
                    {t('files.detail.storagePath')}：{detail.storagePath}
                </span>
                <span>
                    {t('files.createdAt')}：{formatFileTime(detail.createdAt)}
                </span>
            </div>
            <FileRelationsTable relations={detail.relations} />
        </div>
    )
}
