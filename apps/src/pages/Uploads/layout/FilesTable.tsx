/**
 * 文件表格：展示预览缩略图、文件名、归属模块、类型大小、引用数、上传人与详情 / 删除入口。
 * 复用约定：数据与回调由 FilesPage 注入，大小与时间经模块格式化工具展示；
 * 预览列复用 @packages/blocks/ListButtons 的 IconAvatar，详情按钮复用 @packages/components/Button，
 * 删除入口复用 @packages/blocks/DeleteConfirmButton；卡片、列渲染与分页复用 @packages/components/DataTable。
 * 关键约束：无业务状态；仅 image/* 类型把 fileUrl 交给 IconAvatar 加载缩略图，其他类型由 Image 回退占位图标；
 * 引用数大于 0 时提示不可删除；行容器保留 group/item 命名组供删除按钮悬停提亮。
 */
'use client'

import { IconInfoCircle } from '@tabler/icons-react'
import { DeleteConfirmButton } from '@packages/blocks/DeleteConfirmButton'
import { IconAvatar } from '@packages/blocks/ListButtons'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { FileItem } from '@packages/contracts'
import { formatFileSize, formatFileTime } from '@packages/shared-utils/format'
import type { ReactElement, ReactNode } from 'react'

export interface FilesTableProps {
    children?: ReactNode
    items: FileItem[]
    moduleLabels: ReadonlyMap<string, string>
    isLoading: boolean
    page?: number
    totalPages?: number
    onPageChange?: (page: number) => void
    onDetail: (id: number) => void
    onDelete: (id: number) => void | Promise<void>
}

/** 供 DeleteConfirmButton 的 group-hover/item 悬停提亮使用 */
const getRowClassName = (): string => 'group/item'

export const FilesTable = ({
    children,
    items,
    moduleLabels,
    isLoading,
    page,
    totalPages,
    onPageChange,
    onDetail,
    onDelete,
}: FilesTableProps): ReactElement => {
    const columns: Column<FileItem>[] = [
        {
            key: 'preview',
            header: '预览',
            render: (item) => (
                <IconAvatar record={{ image: item.mimeType.startsWith('image/') ? item.fileUrl : undefined }} />
            ),
        },
        { key: 'fileName', header: '文件名', dataIndex: 'fileName', className: 'max-w-64 truncate' },
        {
            key: 'module',
            header: '模块',
            render: (item) => moduleLabels.get(item.module) ?? item.module,
        },
        { key: 'mimeType', header: '类型', dataIndex: 'mimeType', className: 'text-xs' },
        {
            key: 'sizeBytes',
            header: '大小',
            render: (item) => formatFileSize(item.sizeBytes),
        },
        {
            key: 'relationCount',
            header: '引用数',
            render: (item) =>
                item.relationCount > 0 ? (
                    <Badge variant="secondary">{item.relationCount}</Badge>
                ) : (
                    <span className="text-muted-foreground">0</span>
                ),
        },
        { key: 'uploaderId', header: '上传人', dataIndex: 'uploaderId', className: 'text-xs' },
        {
            key: 'createdAt',
            header: '创建时间',
            className: 'whitespace-nowrap text-xs',
            render: (item) => formatFileTime(item.createdAt),
        },
        {
            key: 'actions',
            header: '操作',
            render: (item) => (
                <div className="flex gap-1">
                    <Button
                        variant="outline"
                        size="icon"
                        tooltip="详情"
                        aria-label="详情"
                        onClick={() => onDetail(item.id)}
                    >
                        <IconInfoCircle />
                    </Button>
                    <DeleteConfirmButton
                        tooltip="删除"
                        title="删除文件"
                        description={`确认删除文件「${item.fileName}」？存在业务引用的文件将被拒绝删除。`}
                        onConfirm={() => onDelete(item.id)}
                    />
                </div>
            ),
        },
    ]

    return (
        <DataTable
            columns={columns}
            data={items}
            isLoading={isLoading}
            rowClassName={getRowClassName}
            emptyText="暂无文件记录，请先上传"
            page={page}
            totalPages={totalPages}
            onPageChange={onPageChange}
        >
            {children}
        </DataTable>
    )
}
