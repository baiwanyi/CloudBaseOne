/**
 * 静态站点表格：展示站点标识、独立域名、模板与线上生成版本，承载进入详情与删除操作。
 * 复用约定：数据与回调由 SiteListPage 注入，卡片、列渲染与三态展示复用 @packages/components/DataTable。
 * 关键约束：写操作进行中禁用行内按钮；删除操作需显式二次确认。
 */
'use client'

import { Link } from 'react-router'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { SiteItem } from '@packages/contracts'
import type { ReactElement } from 'react'

export interface SiteTableProps {
    rows: SiteItem[]
    isLoading: boolean
    isMutating: boolean
    onDelete: (item: SiteItem) => void
}

export const SiteTable = ({ rows, isLoading, isMutating, onDelete }: SiteTableProps): ReactElement => {
    const columns: Column<SiteItem>[] = [
        { key: 'name', header: '站点名称', dataIndex: 'name' },
        { key: 'slug', header: '标识', dataIndex: 'slug' },
        {
            key: 'domain',
            header: '独立域名',
            render: (item) =>
                item.domain === null ? (
                    '-'
                ) : (
                    <Badge variant={item.domainStatus === 'active' ? 'secondary' : 'outline'}>{item.domain}</Badge>
                ),
        },
        {
            key: 'activeTemplateId',
            header: '模板版本',
            render: (item) => (item.activeTemplateId === null ? '未激活' : `#${item.activeTemplateId}`),
        },
        {
            key: 'currentBuildId',
            header: '当前生成',
            render: (item) => (item.currentBuildId === null ? '未发布' : `#${item.currentBuildId}`),
        },
        {
            key: 'actions',
            header: '操作',
            className: 'w-40',
            render: (item) => (
                <div className="flex items-center gap-2">
                    <Link
                        className="inline-flex h-8 items-center justify-center rounded-md border px-3 text-sm hover:bg-accent"
                        to={`/sites/${item.id}`}
                    >
                        管理
                    </Link>
                    <Button size="sm" variant="ghost" disabled={isMutating} onClick={() => onDelete(item)}>
                        删除
                    </Button>
                </div>
            ),
        },
    ]

    return <DataTable columns={columns} data={rows} isLoading={isLoading} emptyText="暂无静态站点，请先创建站点" />
}
