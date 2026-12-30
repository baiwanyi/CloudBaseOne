/**
 * 慢请求列表：展示最近捕获的耗时超限请求，空列表时显示占位提示。
 * 复用约定：纯展示组件，数据来自 MetricsSnapshot.slowRequests 白名单字段；
 * 卡片、列渲染与空态复用 @packages/components/DataTable，标题通过 header 插槽注入。
 * 关键约束：按 requestId 作为稳定行键，耗时以秒为单位展示并高亮。
 */
'use client'

import { CardHeader, CardTitle } from '@components/ui/card'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { SlowRequest } from '@packages/contracts'
import type { ReactElement } from 'react'

interface SlowRequestsTableProps {
    requests: readonly SlowRequest[]
}

export function SlowRequestsTable({ requests }: SlowRequestsTableProps): ReactElement {
    const columns: Column<SlowRequest>[] = [
        {
            key: 'timestamp',
            header: '时间',
            className: 'text-gray-400',
            render: (row) => new Date(row.timestamp).toLocaleTimeString(),
        },
        { key: 'path', header: '路径', dataIndex: 'path', className: 'font-mono' },
        { key: 'method', header: '方法', dataIndex: 'method' },
        {
            key: 'durationMs',
            header: '耗时',
            className: 'text-right font-bold text-red-600',
            render: (row) => `${(row.durationMs / 1000).toFixed(1)}s`,
        },
    ]

    return (
        <DataTable
            header={
                <CardHeader>
                    <CardTitle>慢请求（最近 {requests.length} 条）</CardTitle>
                </CardHeader>
            }
            columns={columns}
            data={requests}
            rowKey="requestId"
            emptyText="暂无慢请求"
        />
    )
}
