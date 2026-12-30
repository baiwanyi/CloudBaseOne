/**
 * 内容关联面板：展示已关联文章/页面与候选内容，承载关联、单条生成、独立上传与取消关联。
 * 复用约定：数据与回调由 SiteDetailPage 注入，本组件无请求与业务状态。
 * 关键约束：非法 slug 与下架状态由后端返回并在行内展示；写操作进行中禁用按钮。
 */
'use client'

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import type { SiteContentCandidate, SiteContentItem } from '@packages/contracts'
import type { ReactElement } from 'react'

export interface ContentLinkPanelProps {
    contents: SiteContentItem[]
    candidates: SiteContentCandidate[]
    isPending: boolean
    requiresIndexRefresh: boolean
    onClearIndexRefresh: () => void
    onLink: (publicId: string) => void
    onUnlink: (publicId: string) => void
    onRender: (publicId: string) => void
    onUploadPage: (publicId: string) => void
}

export const ContentLinkPanel = ({
    contents, candidates, isPending, requiresIndexRefresh, onClearIndexRefresh,
    onLink, onUnlink, onRender, onUploadPage,
}: ContentLinkPanelProps): ReactElement => {
    const linkedIds = new Set(contents.map((item) => item.publicId))
    const available = candidates.filter((item) => !linkedIds.has(item.publicId) && item.status === 'published' && item.visibility === 'public')

    return (
        <div className="flex flex-col gap-6">
            {requiresIndexRefresh && (
                <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                    <span>文章增量生成已更新详情页，请重新生成站点以刷新首页与文章列表。</span>
                    <Button type="button" variant="ghost" size="sm" onClick={onClearIndexRefresh}>知道了</Button>
                </div>
            )}
            <div className="flex flex-col gap-2">
                <h3 className="text-base font-medium">已关联内容</h3>
                {contents.length === 0 ? (
                    <p className="text-sm text-muted-foreground">尚未关联内容</p>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>标题</TableHead>
                                <TableHead>类型 / 模式</TableHead>
                                <TableHead>状态</TableHead>
                                <TableHead>路径</TableHead>
                                <TableHead className="w-80">操作</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {contents.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell>
                                        <div>{item.title}</div>
                                        <div className="text-xs text-muted-foreground">{item.publicId}</div>
                                        {item.errorMessage !== null && (
                                            <div className="text-xs text-destructive">{item.errorCode}：{item.errorMessage}</div>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        {item.contentType} / {item.mode}
                                    </TableCell>
                                    <TableCell><Badge variant="outline">{item.status}</Badge></TableCell>
                                    <TableCell>{item.path ?? '-'}</TableCell>
                                    <TableCell>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Button size="sm" variant="outline" disabled={isPending}
                                                onClick={() => onRender(item.publicId)}>
                                                {item.mode === 'upload' ? '恢复为模板生成' : '单条生成'}
                                            </Button>
                                            {item.contentType === 'page' && (
                                                <Button size="sm" variant="outline" disabled={isPending}
                                                    onClick={() => onUploadPage(item.publicId)}>独立上传</Button>
                                            )}
                                            <Button size="sm" variant="ghost" disabled={isPending}
                                                onClick={() => onUnlink(item.publicId)}>取消关联</Button>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </div>
            <div className="flex flex-col gap-2">
                <h3 className="text-base font-medium">可关联内容（已发布公开）</h3>
                {available.length === 0 ? (
                    <p className="text-sm text-muted-foreground">暂无可关联的已发布内容</p>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>标题</TableHead>
                                <TableHead>类型</TableHead>
                                <TableHead>slug</TableHead>
                                <TableHead className="w-28">操作</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {available.map((item) => (
                                <TableRow key={item.publicId}>
                                    <TableCell>{item.title}</TableCell>
                                    <TableCell>{item.contentType}</TableCell>
                                    <TableCell>{item.slug}</TableCell>
                                    <TableCell>
                                        <Button size="sm" variant="outline" disabled={isPending}
                                            onClick={() => onLink(item.publicId)}>关联</Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </div>
        </div>
    )
}
