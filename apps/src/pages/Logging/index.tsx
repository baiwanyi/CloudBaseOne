/**
 * 日志审计控制台：按操作、错误、安全与登录四类查看脱敏日志与活跃告警。
 * 复用约定：数据经 useOperationLogs 获取，页面壳由 AppPage 提供；表格与标签复用 shadcn 组件。
 * 关键约束：仅展示后端白名单 DTO，不直接访问数据库集合；CSV 导出受服务端鉴权与限流约束。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { AppContent, AppDescription, AppHeader, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Alert, AlertDescription, AlertTitle } from '@components/ui/alert'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import type { LogTabType, LoginLogDto, OperationLogDto } from '@packages/contracts'
import { useOperationLogs } from './hook/useOperationLogs'

const TABS: readonly { readonly key: LogTabType; readonly label: string }[] = [
    { key: 'operation', label: '操作日志' },
    { key: 'error', label: '错误日志' },
    { key: 'security', label: '安全日志' },
    { key: 'login', label: '登录日志' },
]

function isLoginLog(row: OperationLogDto | LoginLogDto): row is LoginLogDto {
    return 'userAgent' in row
}

function formatTime(value: string): string {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? new Date(parsed).toLocaleString('zh-CN') : value
}

export default function LoggingPage(): ReactElement {
    const {
        tab, setTab, page, setPage, ip, setIp,
        list, total, isLoading, error, alerts, refresh, exportCsv,
    } = useOperationLogs()
    const [exportError, setExportError] = useState<string | null>(null)

    const handleExport = async (): Promise<void> => {
        setExportError(null)
        try {
            await exportCsv()
        } catch {
            setExportError('导出失败，请检查网络或稍后重试')
        }
    }

    const totalPages = Math.max(1, Math.ceil(total / 20))

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>日志审计</AppTitle>
                <AppDescription>查看系统操作、异常、安全事件与登录记录</AppDescription>
            </AppHeader>
            <AppContent>
                <div className="space-y-4">
                    {alerts.length > 0 && (
                        <Alert>
                            <AlertTitle>安全告警</AlertTitle>
                            <AlertDescription>
                                近 1 小时内有 {alerts.length} 条 IP 异常告警：
                                {alerts.map((alert) => alert.value).join('、')}
                            </AlertDescription>
                        </Alert>
                    )}

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between gap-4">
                            <CardTitle>系统日志</CardTitle>
                            <div className="flex items-center gap-2">
                                <Input
                                    aria-label="按 IP 筛选"
                                    placeholder="按 IP 筛选"
                                    value={ip}
                                    onChange={(event) => setIp(event.target.value.trim())}
                                    className="w-44"
                                />
                                <Button variant="outline" onClick={() => void refresh()}>刷新</Button>
                                {tab !== 'login' && (
                                    <Button variant="outline" onClick={() => void handleExport()}>导出 CSV</Button>
                                )}
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <Tabs value={tab} onValueChange={(value) => setTab(value as LogTabType)}>
                                <TabsList>
                                    {TABS.map((item) => (
                                        <TabsTrigger key={item.key} value={item.key}>{item.label}</TabsTrigger>
                                    ))}
                                </TabsList>
                            </Tabs>

                            {error !== null && <p className="text-sm text-destructive">{error}</p>}
                            {exportError !== null && <p className="text-sm text-destructive">{exportError}</p>}

                            <Table>
                                <TableHeader>
                                    {tab === 'login' ? (
                                        <TableRow>
                                            <TableHead>时间</TableHead>
                                            <TableHead>用户</TableHead>
                                            <TableHead>IP</TableHead>
                                            <TableHead>状态</TableHead>
                                            <TableHead>失败原因</TableHead>
                                            <TableHead>设备指纹</TableHead>
                                            <TableHead>User-Agent</TableHead>
                                        </TableRow>
                                    ) : (
                                        <TableRow>
                                            <TableHead>时间</TableHead>
                                            <TableHead>动作</TableHead>
                                            <TableHead>路由</TableHead>
                                            <TableHead>IP</TableHead>
                                            <TableHead>状态</TableHead>
                                            <TableHead>摘要</TableHead>
                                        </TableRow>
                                    )}
                                </TableHeader>
                                <TableBody>
                                    {isLoading && (
                                        <TableRow>
                                            <TableCell colSpan={7} className="text-center text-muted-foreground">加载中…</TableCell>
                                        </TableRow>
                                    )}
                                    {!isLoading && list.length === 0 && (
                                        <TableRow>
                                            <TableCell colSpan={7} className="text-center text-muted-foreground">暂无日志</TableCell>
                                        </TableRow>
                                    )}
                                    {!isLoading && list.map((row) => (
                                        isLoginLog(row) ? (
                                            <TableRow key={row.id}>
                                                <TableCell>{formatTime(row.createdAt)}</TableCell>
                                                <TableCell>{row.username ?? row.userId ?? '-'}</TableCell>
                                                <TableCell>{row.ip ?? '-'}</TableCell>
                                                <TableCell>
                                                    <Badge variant={row.status === 1 ? 'default' : 'destructive'}>
                                                        {row.status === 1 ? '成功' : '失败'}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell>{row.failureReason ?? '-'}</TableCell>
                                                <TableCell className="font-mono text-xs">{row.deviceFingerprint?.slice(0, 12) ?? '-'}</TableCell>
                                                <TableCell className="max-w-48 truncate">{row.userAgent ?? '-'}</TableCell>
                                            </TableRow>
                                        ) : (
                                            <TableRow key={row.id}>
                                                <TableCell>{formatTime(row.createdAt)}</TableCell>
                                                <TableCell className="font-mono text-xs">{row.action}</TableCell>
                                                <TableCell className="max-w-48 truncate">{row.route}</TableCell>
                                                <TableCell>{row.ip ?? '-'}</TableCell>
                                                <TableCell>{row.status}</TableCell>
                                                <TableCell className="max-w-48 truncate">{row.message ?? '-'}</TableCell>
                                            </TableRow>
                                        )
                                    ))}
                                </TableBody>
                            </Table>

                            <div className="flex items-center justify-between text-sm">
                                <span className="text-muted-foreground">共 {total} 条，第 {page} / {totalPages} 页</span>
                                <div className="flex gap-2">
                                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                                        上一页
                                    </Button>
                                    <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                                        下一页
                                    </Button>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </AppContent>
        </AppPage>
    )
}
