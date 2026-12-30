/**
 * 静态站点表格：展示站点标识、独立域名、模板与线上生成版本，承载进入详情与删除操作。
 * 复用约定：数据与回调由 SiteListPage 注入，无请求与业务状态。
 * 关键约束：写操作进行中禁用行内按钮；删除操作需显式二次确认。
 */
'use client'

import { Link } from 'react-router'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import type { SiteItem } from '@packages/contracts'
import type { ReactElement } from 'react'

export interface SiteTableProps {
    rows: SiteItem[]
    isLoading: boolean
    isMutating: boolean
    onDelete: (item: SiteItem) => void
}

export const SiteTable = ({ rows, isLoading, isMutating, onDelete }: SiteTableProps): ReactElement => {
    if (isLoading) {
        return (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        )
    }
    if (rows.length === 0) {
        return <p className="py-6 text-center text-sm text-muted-foreground">暂无静态站点，请先创建站点</p>
    }
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>站点名称</TableHead>
                    <TableHead>标识</TableHead>
                    <TableHead>独立域名</TableHead>
                    <TableHead>模板版本</TableHead>
                    <TableHead>当前生成</TableHead>
                    <TableHead className="w-40">操作</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map((item) => (
                    <TableRow key={item.id}>
                        <TableCell>{item.name}</TableCell>
                        <TableCell>{item.slug}</TableCell>
                        <TableCell>
                            {item.domain === null ? '-' : (
                                <Badge variant={item.domainStatus === 'active' ? 'secondary' : 'outline'}>
                                    {item.domain}
                                </Badge>
                            )}
                        </TableCell>
                        <TableCell>{item.activeTemplateId === null ? '未激活' : `#${item.activeTemplateId}`}</TableCell>
                        <TableCell>{item.currentBuildId === null ? '未发布' : `#${item.currentBuildId}`}</TableCell>
                        <TableCell>
                            <div className="flex items-center gap-2">
                                <Link className="inline-flex h-8 items-center justify-center rounded-md border px-3 text-sm hover:bg-accent"
                                    to={`/sites/${item.id}`}>管理</Link>
                                <Button size="sm" variant="ghost" disabled={isMutating} onClick={() => onDelete(item)}>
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
