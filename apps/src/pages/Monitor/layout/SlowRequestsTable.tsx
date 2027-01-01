/**
 * 慢请求列表：展示最近捕获的耗时超限请求，空列表时显示占位提示。
 * 复用约定：纯展示组件，数据来自 MetricsSnapshot.slowRequests 白名单字段；
 * 卡片、列渲染与空态复用 @packages/components/DataTable，标题通过 DataTableTitle 插槽注入。
 * 关键约束：按 requestId 作为稳定行键，耗时以秒为单位展示并高亮。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { DataTable, DataTableTitle } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { SlowRequest } from '@packages/contracts'
import type { ReactElement } from 'react'

interface SlowRequestsTableProps {
    requests: readonly SlowRequest[]
}

export function SlowRequestsTable({ requests }: SlowRequestsTableProps): ReactElement {
    const { t } = useTranslation()
    const columns: Column<SlowRequest>[] = [
        {
            key: 'timestamp',
            header: t('common.time'),
            className: 'text-gray-400',
            render: (row) => new Date(row.timestamp).toLocaleTimeString(),
        },
        { key: 'path', header: t('monitor.table.path'), dataIndex: 'path', className: 'font-mono' },
        { key: 'method', header: t('monitor.table.method'), dataIndex: 'method' },
        {
            key: 'durationMs',
            header: t('monitor.table.duration'),
            className: 'text-right font-bold text-red-600',
            render: (row) => `${(row.durationMs / 1000).toFixed(1)}s`,
        },
    ]

    return (
        <DataTable columns={columns} data={requests} rowKey="requestId" emptyText={t('monitor.table.empty')}>
            <DataTableTitle>{t('monitor.table.slowRequests', { count: requests.length })}</DataTableTitle>
        </DataTable>
    )
}
