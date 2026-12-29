/**
 * 登录轮播列表表格：按排序展示客户故事文章与轮播操作入口。
 * 复用约定：数据与回调由页面经 props 注入，组件仅负责展示；加载态复用 Skeleton 占位。
 * 关键约束：禁用边界项的上移/下移；组件内不发起请求、不持有页面级状态。
 */
'use client'

import { IconArrowDown, IconArrowUp, IconFileText, IconEye, IconEyeOff, IconSettings, IconTrash } from '@tabler/icons-react'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Button } from '@packages/components/Button'
import type { AdminCarouselItem } from '@packages/contracts'
import type { ReactElement } from 'react'

interface LoginCarouselTableProps {
    items: readonly AdminCarouselItem[]
    isLoading: boolean
    onEdit: (item: AdminCarouselItem) => void
    onEditArticle: (item: AdminCarouselItem) => void
    onPublish: (item: AdminCarouselItem) => void
    onDelete: (item: AdminCarouselItem) => void
    onMoveUp: (id: number) => void
    onMoveDown: (id: number) => void
}

export function LoginCarouselTable({
    items,
    isLoading,
    onEdit,
    onEditArticle,
    onPublish,
    onDelete,
    onMoveUp,
    onMoveDown,
}: LoginCarouselTableProps): ReactElement {
    if (isLoading) {
        return (
            <div className="space-y-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
            </div>
        )
    }

    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead className="w-28">预览</TableHead>
                    <TableHead>标题</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead className="w-24">排序</TableHead>
                    <TableHead className="w-72">操作</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {items.map((item, index) => (
                    <TableRow key={item.id}>
                        <TableCell>
                            {item.imageUrl.length > 0
                                ? <img src={item.imageUrl} alt={item.title} className="h-12 w-20 rounded object-cover" />
                                : <div className="flex h-12 w-20 items-center justify-center rounded bg-muted text-xs text-muted-foreground">未设图</div>}
                        </TableCell>
                        <TableCell>
                            <div className="font-medium">{item.title}</div>
                            {item.badge.length > 0 && (
                                <span className="mt-1 inline-block rounded bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">
                                    {item.badge}
                                </span>
                            )}
                        </TableCell>
                        <TableCell>{item.status === 'published' ? '已启用' : '草稿'}</TableCell>
                        <TableCell className="font-mono text-sm">{item.sortOrder}</TableCell>
                        <TableCell>
                            <div className="flex items-center gap-1">
                                <Button
                                    variant="outline"
                                    size="icon"
                                    tooltip="上移"
                                    aria-label="上移"
                                    disabled={index === 0}
                                    onClick={() => onMoveUp(item.id)}
                                >
                                    <IconArrowUp />
                                </Button>
                                <Button
                                    variant="outline"
                                    size="icon"
                                    tooltip="下移"
                                    aria-label="下移"
                                    disabled={index === items.length - 1}
                                    onClick={() => onMoveDown(item.id)}
                                >
                                    <IconArrowDown />
                                </Button>
                                <Button
                                    variant="outline"
                                    size="icon"
                                    tooltip="轮播设置"
                                    aria-label="轮播设置"
                                    onClick={() => onEdit(item)}
                                >
                                    <IconSettings />
                                </Button>
                                <Button
                                    variant="outline"
                                    size="icon"
                                    tooltip="编辑文章"
                                    aria-label="编辑文章"
                                    onClick={() => onEditArticle(item)}
                                >
                                    <IconFileText />
                                </Button>
                                <Button
                                    variant="outline"
                                    size="icon"
                                    tooltip={item.status === 'published' ? '停用' : '启用'}
                                    aria-label={item.status === 'published' ? '停用' : '启用'}
                                    onClick={() => onPublish(item)}
                                >
                                    {item.status === 'published' ? <IconEyeOff /> : <IconEye />}
                                </Button>
                                <Button
                                    variant="outline"
                                    size="icon"
                                    tooltip="删除"
                                    aria-label="删除"
                                    onClick={() => onDelete(item)}
                                >
                                    <IconTrash />
                                </Button>
                            </div>
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    )
}
