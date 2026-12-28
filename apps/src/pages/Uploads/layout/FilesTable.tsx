/**
 * 文件表格：展示文件名、归属模块、类型大小、引用数、上传人与操作入口。
 * 复用约定：数据与回调由 FilesPage 注入，大小与时间经模块格式化工具展示。
 * 关键约束：无业务状态；加载骨架与空态齐备，引用数大于 0 时提示不可删除。
 */
'use client'

import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { FileItem } from '@packages/contracts'
import { formatFileSize, formatFileTime } from '@packages/shared-utils/format'
import type { ReactElement } from 'react'

export interface FilesTableProps {
    items: FileItem[]
    moduleLabels: ReadonlyMap<string, string>
    isLoading: boolean
    onDetail: (id: number) => void
    onDelete: (item: FileItem) => void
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
                    <TableRow key={item.id}>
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
                            <div className="flex gap-2">
                                <Button variant="outline" size="sm" onClick={() => onDetail(item.id)}>
                                    详情
                                </Button>
                                <Button variant="outline" size="sm" onClick={() => onDelete(item)}>
                                    删除
                                </Button>
                            </div>
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    )
}
