/**
 * 积分明细页：展示积分活动、流水、趋势与平台账本，并支持导出 CSV。
 * 复用约定：服务端数据经 creditService 与 TanStack Query 管理，导出复用服务端白名单数据。
 * 关键约束：积分数量与单价由服务端重算，页面仅展示与导出脱敏摘要。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState, type ReactElement } from 'react'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { creditService } from '../../services/credit.service'

interface LedgerRow {
    id: number
    delta: number
    balanceAfter: number
    eventType: string
    refId: string | null
    createdAt: string
}

interface TrendRow {
    statDate: string
    granted: number
    consumed: number
    net: number
}

interface CampaignRow {
    id: number
    code: string
    name: string
    rewardCredits: number
    status: number
}

const EVENT_LABELS: Readonly<Record<string, string>> = {
    GRANT: '发放',
    RESERVE: '预留',
    COMMIT: '扣减',
    RELEASE: '释放',
    ADJUST: '调整',
}

export default function LedgerPage(): ReactElement {
    const [eventType, setEventType] = useState<string | undefined>(undefined)
    const campaignsQuery = useQuery({ queryKey: ['credit-ledger', 'campaigns'], queryFn: () => creditService.campaigns() })
    const ledgerQuery = useQuery({
        queryKey: ['credit-ledger', 'list', eventType ?? 'all'],
        queryFn: () => creditService.ledgerList({ eventType }),
    })
    const trendQuery = useQuery({ queryKey: ['credit-ledger', 'trend'], queryFn: () => creditService.trend(14) })
    const platformQuery = useQuery({ queryKey: ['credit-ledger', 'platform'], queryFn: () => creditService.ledgerPlatform() })

    const handleExport = (): void => {
        const rows = (ledgerQuery.data as { items?: LedgerRow[] } | undefined)?.items ?? []
        const lines = [
            '时间,类型,变动,余额,关联标识',
            ...rows.map((row) =>
                [row.createdAt, EVENT_LABELS[row.eventType] ?? row.eventType, row.delta, row.balanceAfter, row.refId ?? ''].join(','),
            ),
        ]
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = 'credit-ledger.csv'
        anchor.click()
        URL.revokeObjectURL(url)
    }

    const ledgerRows = (ledgerQuery.data as { items?: LedgerRow[] } | undefined)?.items ?? []
    const trendRows = trendQuery.data?.items as TrendRow[] | undefined
    const campaignRows = campaignsQuery.data?.items as CampaignRow[] | undefined
    const platformRows = platformQuery.data?.items as Array<{ source: string; grantCount: number; totalGranted: number }> | undefined

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>积分明细</AppTitle>
                <AppDescription>查看积分活动、流水、趋势与平台账本，导出脱敏流水摘要</AppDescription>
            </AppHeader>
            {ledgerQuery.error instanceof Error && <AppMessage title={ledgerQuery.error.message} variant="destructive" />}
            <AppContent>
                <div className="flex flex-col gap-6">
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">积分活动</h2>
                        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                            {(campaignRows ?? []).map((row) => (
                                <span key={row.id} className="rounded border px-2 py-1">
                                    {row.name}（{row.code}）：每日 {row.rewardCredits} 积分 · {row.status === 1 ? '生效' : '停用'}
                                </span>
                            ))}
                        </div>
                    </section>
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">积分趋势</h2>
                        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                            {(trendRows ?? []).map((row) => (
                                <span key={row.statDate} className="rounded border px-2 py-1">
                                    {row.statDate}：发放 {row.granted} / 扣减 {row.consumed}
                                </span>
                            ))}
                        </div>
                    </section>
                    <section className="flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                            <h2 className="text-sm font-semibold">积分流水</h2>
                            <div className="flex items-center gap-2">
                                <Select
                                    value={eventType ?? 'all'}
                                    onValueChange={(next) => {
                                        if (next !== null) setEventType(next === 'all' ? undefined : next)
                                    }}
                                >
                                    <SelectTrigger className="w-32">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">全部类型</SelectItem>
                                        {Object.entries(EVENT_LABELS).map(([value, label]) => (
                                            <SelectItem key={value} value={value}>
                                                {label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                <Button variant="outline" size="sm" onClick={handleExport}>
                                    导出 CSV
                                </Button>
                            </div>
                        </div>
                        {ledgerQuery.isLoading ? (
                            <Skeleton className="h-8 w-full" />
                        ) : ledgerRows.length === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无积分流水</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>时间</TableHead>
                                        <TableHead>类型</TableHead>
                                        <TableHead>变动</TableHead>
                                        <TableHead>余额</TableHead>
                                        <TableHead>关联标识</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {ledgerRows.map((row) => (
                                        <TableRow key={row.id}>
                                            <TableCell className="text-xs">{row.createdAt}</TableCell>
                                            <TableCell>{EVENT_LABELS[row.eventType] ?? row.eventType}</TableCell>
                                            <TableCell>{row.delta}</TableCell>
                                            <TableCell>{row.balanceAfter}</TableCell>
                                            <TableCell className="font-mono text-xs">{row.refId ?? '-'}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </section>
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">平台账本（按来源）</h2>
                        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                            {(platformRows ?? []).map((row) => (
                                <span key={row.source} className="rounded border px-2 py-1">
                                    {row.source}：{row.grantCount} 笔 / {row.totalGranted} 积分
                                </span>
                            ))}
                        </div>
                    </section>
                </div>
            </AppContent>
        </AppPage>
    )
}
