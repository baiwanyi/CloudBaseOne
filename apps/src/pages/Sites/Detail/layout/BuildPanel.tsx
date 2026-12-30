/**
 * 生成与发布面板：触发全站生成并预览，展示生成历史与失败补偿状态，支持历史回滚。
 * 复用约定：数据与回调由 SiteDetailPage 注入，预览弹窗由 PreviewDialog 单独承载。
 * 关键约束：失败需区分 failed 与 needs_manual_recovery；仅历史 published/superseded 版本允许回滚。
 */
'use client'

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import type { SiteBuildItem } from '@packages/contracts'
import type { ReactElement } from 'react'

export interface BuildPanelProps {
    builds: SiteBuildItem[]
    isPending: boolean
    onGeneratePreview: () => void
    onPublish: (buildId?: number) => void
    onRollback: (buildId: number) => void
}

export const BuildPanel = ({ builds, isPending, onGeneratePreview, onPublish, onRollback }: BuildPanelProps): ReactElement => (
    <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
            <Button type="button" disabled={isPending} onClick={onGeneratePreview}>生成并预览</Button>
            <span className="text-xs text-muted-foreground">
                生成写入私有桶快照并签发预览链接；确认发布后按差异更新站点桶。
            </span>
        </div>
        {builds.length === 0 ? (
            <p className="text-sm text-muted-foreground">暂无生成记录</p>
        ) : (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>版本</TableHead>
                        <TableHead>状态</TableHead>
                        <TableHead>来源</TableHead>
                        <TableHead>页面数</TableHead>
                        <TableHead>创建时间</TableHead>
                        <TableHead className="w-56">操作</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {builds.map((item) => (
                        <TableRow key={item.id}>
                            <TableCell>#{item.id}</TableCell>
                            <TableCell>
                                <Badge variant={item.status === 'published' ? 'secondary' : 'outline'}>{item.status}</Badge>
                                {item.errorMessage !== null && (
                                    <div className="text-xs text-destructive">{item.errorCode}：{item.errorMessage}</div>
                                )}
                            </TableCell>
                            <TableCell>{item.source}{item.sourceBuildId === null ? '' : ` #${item.sourceBuildId}`}</TableCell>
                            <TableCell>{item.pageCount}</TableCell>
                            <TableCell>{item.createdAt}</TableCell>
                            <TableCell>
                                <div className="flex items-center gap-2">
                                    {item.status === 'previewed' && (
                                        <Button size="sm" variant="outline" disabled={isPending}
                                            onClick={() => onPublish(item.id)}>直接发布</Button>
                                    )}
                                    {['published', 'superseded'].includes(item.status) && (
                                        <Button size="sm" variant="ghost" disabled={isPending}
                                            onClick={() => onRollback(item.id)}>回滚</Button>
                                    )}
                                </div>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )}
    </div>
)
