/**
 * 快照列表表格：展示快照元数据、状态标签、操作按钮与分页条。
 * 复用约定：由 SnapshotsPage 注入列表、分页与操作回调，文案与状态映射复用 Snapshots.types，格式化复用 @packages/shared-utils/format。
 * 关键约束：仅展示快照元数据，不提供文件下载或恢复；已删除快照禁用删除按钮。
 */
'use client'

import { type ReactElement } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import type { DataSnapshotDto } from '@packages/contracts'
import { formatFileSize, formatFileTime } from '@packages/shared-utils/format'
import { SNAPSHOT_STATUS_LABELS, SNAPSHOT_TYPE_LABELS, snapshotStatusVariant } from '../Snapshots.types'

interface SnapshotsTableProps {
    list: readonly DataSnapshotDto[]
    total: number
    page: number
    totalPages: number
    isLoading: boolean
    onPageChange: (page: number) => void
    onOpenDetail: (id: number) => void
    onRequestDelete: (snapshot: DataSnapshotDto) => void
}

export const SnapshotsTable = ({
    list,
    total,
    page,
    totalPages,
    isLoading,
    onPageChange,
    onOpenDetail,
    onRequestDelete,
}: SnapshotsTableProps): ReactElement => (
    <Card>
        <CardHeader>
            <CardTitle>快照列表</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>名称</TableHead>
                        <TableHead>类型</TableHead>
                        <TableHead>状态</TableHead>
                        <TableHead>大小</TableHead>
                        <TableHead>创建人</TableHead>
                        <TableHead>创建时间</TableHead>
                        <TableHead>过期时间</TableHead>
                        <TableHead>操作</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {isLoading && (
                        <TableRow>
                            <TableCell colSpan={8} className="text-center text-muted-foreground">
                                加载中…
                            </TableCell>
                        </TableRow>
                    )}
                    {!isLoading && list.length === 0 && (
                        <TableRow>
                            <TableCell colSpan={8} className="text-center text-muted-foreground">
                                暂无快照
                            </TableCell>
                        </TableRow>
                    )}
                    {!isLoading &&
                        list.map((row) => (
                            <TableRow key={row.id}>
                                <TableCell className="max-w-56 truncate">{row.name}</TableCell>
                                <TableCell>{SNAPSHOT_TYPE_LABELS[row.type]}</TableCell>
                                <TableCell>
                                    <Badge variant={snapshotStatusVariant(row.status)}>
                                        {SNAPSHOT_STATUS_LABELS[row.status]}
                                    </Badge>
                                </TableCell>
                                <TableCell>{formatFileSize(row.fileSizeBytes)}</TableCell>
                                <TableCell className="text-xs">{row.createdBy ?? '-'}</TableCell>
                                <TableCell className="whitespace-nowrap text-xs">
                                    {formatFileTime(row.createdAt)}
                                </TableCell>
                                <TableCell className="whitespace-nowrap text-xs">
                                    {row.expiredAt === null ? '-' : formatFileTime(row.expiredAt)}
                                </TableCell>
                                <TableCell>
                                    <div className="flex gap-2">
                                        <Button variant="outline" size="sm" onClick={() => onOpenDetail(row.id)}>
                                            详情
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={row.status === 'DELETED'}
                                            onClick={() => onRequestDelete(row)}
                                        >
                                            删除
                                        </Button>
                                    </div>
                                </TableCell>
                            </TableRow>
                        ))}
                </TableBody>
            </Table>

            <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">
                    共 {total} 条，第 {page} / {totalPages} 页
                </span>
                <div className="flex gap-2">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
                        上一页
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={page >= totalPages}
                        onClick={() => onPageChange(page + 1)}
                    >
                        下一页
                    </Button>
                </div>
            </div>
        </CardContent>
    </Card>
)
