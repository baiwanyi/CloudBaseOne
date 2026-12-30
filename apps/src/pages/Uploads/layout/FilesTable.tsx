/**
 * 文件表格：展示预览缩略图、文件名、归属模块、类型大小、引用数、上传人与详情 / 删除入口。
 * 复用约定：数据与回调由 FilesPage 注入，大小与时间经模块格式化工具展示；
 * 预览列复用 @packages/blocks/ListButtons 的 IconAvatar，详情按钮复用 @packages/components/Button，
 * 删除入口复用 @packages/blocks/DeleteConfirmButton 的行内二次确认。
 * 关键约束：无业务状态；仅 image/* 类型把 fileUrl 交给 IconAvatar 加载缩略图，其他类型由 Image 回退占位图标；
 * 加载骨架与空态齐备，引用数大于 0 时提示不可删除；行容器提供 group/item 命名组供删除按钮悬停提亮。
 */
'use client'

import { IconInfoCircle } from '@tabler/icons-react'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { DeleteConfirmButton } from '@packages/blocks/DeleteConfirmButton'
import { IconAvatar } from '@packages/blocks/ListButtons'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import type { FileItem } from '@packages/contracts'
import { formatFileSize, formatFileTime } from '@packages/shared-utils/format'
import type { ReactElement } from 'react'

export interface FilesTableProps {
    items: FileItem[]
    moduleLabels: ReadonlyMap<string, string>
    isLoading: boolean
    onDetail: (id: number) => void
    onDelete: (id: number) => void | Promise<void>
}

export const FilesTable = ({ items, moduleLabels, isLoading, onDetail, onDelete }: FilesTableProps): ReactElement => {
    if (isLoading) {
        return (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        )
    }
    if (items.length === 0) {
        return <p className="py-8 text-center text-sm text-muted-foreground">暂无文件记录，请先上传</p>
    }
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>预览</TableHead>
                    <TableHead>文件名</TableHead>
                    <TableHead>模块</TableHead>
                    <TableHead>类型</TableHead>
                    <TableHead>大小</TableHead>
                    <TableHead>引用数</TableHead>
                    <TableHead>上传人</TableHead>
                    <TableHead>创建时间</TableHead>
                    <TableHead>操作</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {items.map((item) => (
                    <TableRow key={item.id} className="group/item">
                        <TableCell>
                            <IconAvatar
                                record={{ image: item.mimeType.startsWith('image/') ? item.fileUrl : undefined }}
                            />
                        </TableCell>
                        <TableCell className="max-w-64 truncate">{item.fileName}</TableCell>
                        <TableCell>{moduleLabels.get(item.module) ?? item.module}</TableCell>
                        <TableCell className="text-xs">{item.mimeType}</TableCell>
                        <TableCell>{formatFileSize(item.sizeBytes)}</TableCell>
                        <TableCell>
                            {item.relationCount > 0 ? (
                                <Badge variant="secondary">{item.relationCount}</Badge>
                            ) : (
                                <span className="text-muted-foreground">0</span>
                            )}
                        </TableCell>
                        <TableCell className="text-xs">{item.uploaderId ?? '-'}</TableCell>
                        <TableCell className="whitespace-nowrap text-xs">{formatFileTime(item.createdAt)}</TableCell>
                        <TableCell>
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
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    )
}
