/**
 * 数据快照管理页：查看手动与每日快照元信息，支持创建、详情查看与二次确认删除。
 * 复用约定：数据与操作由 useSnapshots 提供，表格、弹窗与分页复用 shadcn 组件；大小与时间经文件模块格式化工具展示。
 * 关键约束：仅展示快照元数据，不提供快照文件内容下载或恢复；删除需在确认弹窗中二次确认。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { DataSnapshotDto, SnapshotStatus, SnapshotType } from '@packages/contracts'
import { useSnapshots } from './hook/useSnapshots'
import { SnapshotCreateDialog } from './layout/SnapshotCreateDialog'
import { SnapshotDeleteDialog } from './layout/SnapshotDeleteDialog'
import { SnapshotDetailDialog } from './layout/SnapshotDetailDialog'
import { formatFileSize, formatFileTime } from '../../../../modules/file/format'

const TYPE_LABELS: Readonly<Record<SnapshotType, string>> = { MANUAL: '手动', DAILY: '每日' }

const STATUS_LABELS: Readonly<Record<SnapshotStatus, string>> = {
    CREATING: '创建中',
    READY: '就绪',
    FAILED: '失败',
    DELETED: '已删除',
}

function statusVariant(status: SnapshotStatus): 'default' | 'secondary' | 'destructive' | 'outline' {
    if (status === 'READY') return 'default'
    if (status === 'FAILED') return 'destructive'
    if (status === 'DELETED') return 'outline'
    return 'secondary'
}

export default function SnapshotsPage(): ReactElement {
    const {
        page,
        setPage,
        list,
        total,
        isLoading,
        error,
        refresh,
        isCreating,
        createError,
        create,
        resetCreateError,
        isDeleting,
        deleteError,
        remove,
        resetDeleteError,
        isDetailOpen,
        detail,
        isDetailLoading,
        detailError,
        openDetail,
        closeDetail,
    } = useSnapshots()
    const [isCreateOpen, setCreateOpen] = useState(false)
    const [deleteTarget, setDeleteTarget] = useState<DataSnapshotDto | null>(null)

    const totalPages = Math.max(1, Math.ceil(total / 20))

    const handleOpenCreate = (): void => {
        resetCreateError()
        setCreateOpen(true)
    }

    const handleCloseCreate = (): void => {
        resetCreateError()
        setCreateOpen(false)
    }

    const handleRequestDelete = (snapshot: DataSnapshotDto): void => {
        resetDeleteError()
        setDeleteTarget(snapshot)
    }

    const handleCloseDelete = (): void => {
        resetDeleteError()
        setDeleteTarget(null)
    }

    const handleConfirmDelete = async (): Promise<void> => {
        if (deleteTarget === null) return
        const didDelete = await remove(deleteTarget.id)
        if (didDelete) handleCloseDelete()
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>数据快照</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={() => void refresh()}>
                        刷新
                    </Button>
                    <Button onClick={handleOpenCreate}>新建快照</Button>
                </AppAction>
                <AppDescription>手动或每日快照的元数据列表，快照文件加密保存在云存储并按保留期自动清理</AppDescription>
            </AppHeader>
            {error !== null && <AppMessage title={error} variant="destructive" />}
            <AppContent>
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
                                            <TableCell>{TYPE_LABELS[row.type]}</TableCell>
                                            <TableCell>
                                                <Badge variant={statusVariant(row.status)}>
                                                    {STATUS_LABELS[row.status]}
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
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => openDetail(row.id)}
                                                    >
                                                        详情
                                                    </Button>
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        disabled={row.status === 'DELETED'}
                                                        onClick={() => handleRequestDelete(row)}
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
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={page <= 1}
                                    onClick={() => setPage(page - 1)}
                                >
                                    上一页
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={page >= totalPages}
                                    onClick={() => setPage(page + 1)}
                                >
                                    下一页
                                </Button>
                            </div>
                        </div>
                    </CardContent>
                </Card>
                <SnapshotCreateDialog
                    open={isCreateOpen}
                    isSubmitting={isCreating}
                    error={createError}
                    onSubmit={create}
                    onClose={handleCloseCreate}
                />
                <SnapshotDeleteDialog
                    open={deleteTarget !== null}
                    snapshot={deleteTarget}
                    isSubmitting={isDeleting}
                    error={deleteError}
                    onConfirm={() => void handleConfirmDelete()}
                    onClose={handleCloseDelete}
                />
                <SnapshotDetailDialog
                    open={isDetailOpen}
                    detail={detail}
                    isLoading={isDetailLoading}
                    error={detailError}
                    onClose={closeDetail}
                />
            </AppContent>
        </AppPage>
    )
}
