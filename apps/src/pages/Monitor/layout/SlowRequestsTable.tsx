/**
 * 慢请求列表：展示最近捕获的耗时超限请求，空列表时显示占位提示。
 * 复用约定：纯展示组件，数据来自 MetricsSnapshot.slowRequests 白名单字段。
 * 关键约束：按 requestId 作为稳定行键，耗时以秒为单位展示并高亮。
 */
'use client'

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { SlowRequest } from '@packages/contracts'
import type { ReactElement } from 'react'

interface SlowRequestsTableProps {
    requests: readonly SlowRequest[]
}

export function SlowRequestsTable({ requests }: SlowRequestsTableProps): ReactElement {
    return (
        <div className="space-y-2">
            <span className="text-muted-foreground">慢请求（最近 {requests.length} 条）</span>
            {requests.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">暂无慢请求</p>
            ) : (
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>时间</TableHead>
                            <TableHead>路径</TableHead>
                            <TableHead>方法</TableHead>
                            <TableHead className="text-right">耗时</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {requests.map((row) => (
                            <TableRow key={row.requestId}>
                                <TableCell className="text-gray-400">
                                    {new Date(row.timestamp).toLocaleTimeString()}
                                </TableCell>
                                <TableCell className="font-mono">{row.path}</TableCell>
                                <TableCell>{row.method}</TableCell>
                                <TableCell className="text-right font-bold text-red-600">
                                    {(row.durationMs / 1000).toFixed(1)}s
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
        </div>
    )
}
