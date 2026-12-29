/**
 * 文件详情内容：展示文件元数据与业务引用列表。
 * 复用约定：详情与模块标签由 FileDetailDialog 注入，大小与时间经模块格式化工具展示；
 * 引用列表作为文件内内部组件渲染，不对外导出。
 * 关键约束：无业务状态；引用列表为空时展示空态，引用来源只读展示；长文本通过 break-all 与 min-w-0 防止撑破布局。
 */
'use client'

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { FileDetail, FileRelationItem } from '@packages/contracts'
import { formatFileSize, formatFileTime } from '@packages/shared-utils/format'
import type { ReactElement } from 'react'

interface FileRelationsTableProps {
    relations: readonly FileRelationItem[]
}

function FileRelationsTable({ relations }: FileRelationsTableProps): ReactElement {
    return (
        <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">业务引用（{relations.length}）</p>
            {relations.length === 0 ? (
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
                        {relations.map((relation) => (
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
    )
}

export interface FileDetailContentProps {
    detail: FileDetail
    moduleLabels: ReadonlyMap<string, string>
}

export function FileDetailContent({ detail, moduleLabels }: FileDetailContentProps): ReactElement {
    return (
        <div className="flex flex-col gap-4">
            <div className="grid gap-2 text-sm break-all *:min-w-0 md:grid-cols-2">
                <span>文件 ID：{detail.id}</span>
                <span>归属模块：{moduleLabels.get(detail.module) ?? detail.module}</span>
                <span>文件类型：{detail.mimeType}</span>
                <span>文件大小：{formatFileSize(detail.sizeBytes)}</span>
                <span>上传人：{detail.uploaderId ?? '-'}</span>
                <span>MD5：{detail.md5 ?? '-'}</span>
                <span>存储路径：{detail.storagePath}</span>
                <span>创建时间：{formatFileTime(detail.createdAt)}</span>
            </div>
            <FileRelationsTable relations={detail.relations} />
        </div>
    )
}
