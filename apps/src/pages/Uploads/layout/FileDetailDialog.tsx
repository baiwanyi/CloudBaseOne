/**
 * 文件详情弹窗：展示文件元数据、存储路径与业务引用列表。
 * 复用约定：详情与加载状态由 FilesPage 注入，大小与时间经模块格式化工具展示。
 * 关键约束：无业务状态；引用列表为空时展示空态，引用来源只读展示。
 */
'use client'

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { FileDetail } from '@packages/contracts'
import { formatFileSize, formatFileTime } from '@packages/shared-utils/format'
import type { ReactElement } from 'react'

export interface FileDetailDialogProps {
    open: boolean
    detail: FileDetail | null
    moduleLabels: ReadonlyMap<string, string>
    isLoading: boolean
    onClose: () => void
}

export const FileDetailDialog = ({
    open,
    detail,
    moduleLabels,
    isLoading,
    onClose,
}: FileDetailDialogProps): ReactElement => (
    <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
    >
        <DialogContent className="max-w-3xl">
            <DialogHeader>
                <DialogTitle>文件详情{detail === null ? '' : ` - ${detail.fileName}`}</DialogTitle>
                <DialogDescription>登记信息与业务引用关系；存在引用的文件不可删除</DialogDescription>
            </DialogHeader>
            {isLoading ? (
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                </div>
            ) : detail === null ? (
                <p className="py-4 text-center text-sm text-muted-foreground">暂无文件详情</p>
            ) : (
                <div className="flex flex-col gap-4">
                    <div className="grid gap-2 text-sm md:grid-cols-2">
                        <span>文件 ID：{detail.id}</span>
                        <span>归属模块：{moduleLabels.get(detail.module) ?? detail.module}</span>
                        <span>文件类型：{detail.mimeType}</span>
                        <span>文件大小：{formatFileSize(detail.sizeBytes)}</span>
                        <span>上传人：{detail.uploaderId ?? '-'}</span>
                        <span>MD5：{detail.md5 ?? '-'}</span>
                        <span>存储路径：{detail.storagePath}</span>
                        <span>创建时间：{formatFileTime(detail.createdAt)}</span>
                    </div>
                    <div className="flex flex-col gap-2">
                        <p className="text-sm text-muted-foreground">业务引用（{detail.relations.length}）</p>
                        {detail.relations.length === 0 ? (
                            <p className="py-4 text-center text-sm text-muted-foreground">暂无业务引用</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>引用类型</TableHead>
                                        <TableHead>对象 ID</TableHead>
                                        <TableHead>字段</TableHead>
                                        <TableHead>创建时间</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {detail.relations.map((relation) => (
                                        <TableRow key={relation.id}>
                                            <TableCell className="font-mono text-xs">{relation.refType}</TableCell>
                                            <TableCell>{relation.refId}</TableCell>
                                            <TableCell className="font-mono text-xs">{relation.refField}</TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {formatFileTime(relation.createdAt)}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </div>
                </div>
            )}
        </DialogContent>
    </Dialog>
)
