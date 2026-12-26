/**
 * 日志审计控制台：按操作、错误、安全与登录四类查看脱敏日志，支持筛选、详情 Diff 与 CSV 导出。
 * 复用约定：数据经 useOperationLogs 获取，页面壳由 AppPage 提供；表格、标签与弹窗复用 shadcn 组件。
 * 关键约束：仅展示后端白名单 DTO，不直接访问数据库；导出受服务端鉴权、确认标记与限流约束。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import type { LogTabType, LoginLogDto, OperationLogDto, SystemLogType } from '@packages/contracts'
import { useOperationLogs } from './hook/useOperationLogs'
import { OperationLogDetailDialog } from './OperationLogDetailDialog'

const TABS: readonly { readonly key: LogTabType; readonly label: string }[] = [
    { key: 'operation', label: '操作日志' },
    { key: 'error', label: '错误日志' },
    { key: 'security', label: '安全日志' },
    { key: 'login', label: '登录日志' },
]

const TYPE_LABELS: Readonly<Record<SystemLogType, string>> = {
    operation: '操作',
    error: '错误',
    security: '安全',
}

function isLoginLog(row: OperationLogDto | LoginLogDto): row is LoginLogDto {
    return 'loginType' in row
}

function formatTime(value: string): string {
    const numeric = Number(value)
    const date = value.length > 0 && Number.isFinite(numeric) ? new Date(numeric) : new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN')
}

export default function LoggingPage(): ReactElement {
    const {
        tab,
        setTab,
        page,
        setPage,
        keyword,
        setKeyword,
        ip,
        setIp,
        startDate,
        setStartDate,
        endDate,
        setEndDate,
        list,
        total,
        isLoading,
        error,
        refresh,
        exportCsv,
        isDetailOpen,
        detail,
        isDetailLoading,
        detailError,
        openDetail,
        closeDetail,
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
    const pageMessage = error || exportError
    const columnCount = tab === 'login' ? 6 : 8

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>日志审计</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={() => void refresh()}>
                        刷新
                    </Button>
                    {tab !== 'login' && (
                        <Button variant="outline" onClick={() => void handleExport()}>
                            导出 CSV
                        </Button>
                    )}
                </AppAction>
                <AppDescription>查看系统操作、异常、安全事件与登录记录，变更 Diff 已脱敏</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <div className="space-y-4">
                    <Card>
                        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                            <CardTitle>系统日志</CardTitle>
                            {tab === 'login' ? (
                                <Input
                                    placeholder="按用户名或 IP 筛选"
                                    value={keyword}
                                    onChange={(event) => setKeyword(event.target.value.trim())}
                                    className="w-52"
                                />
                            ) : (
                                <div className="flex flex-wrap items-center gap-2">
                                    <Input
                                        placeholder="模块/动作/消息关键词"
                                        value={keyword}
                                        onChange={(event) => setKeyword(event.target.value.trim())}
                                        className="w-48"
                                    />
                                    <Input
                                        placeholder="IP 精确匹配"
                                        value={ip}
                                        onChange={(event) => setIp(event.target.value.trim())}
                                        className="w-36"
                                    />
                                    <Input
                                        type="date"
                                        aria-label="开始日期"
                                        value={startDate}
                                        onChange={(event) => setStartDate(event.target.value)}
                                        className="w-36"
                                    />
                                    <Input
                                        type="date"
                                        aria-label="结束日期"
                                        value={endDate}
                                        onChange={(event) => setEndDate(event.target.value)}
                                        className="w-36"
                                    />
                                </div>
                            )}
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <Tabs value={tab} onValueChange={(value) => setTab(value as LogTabType)}>
                                <TabsList>
                                    {TABS.map((item) => (
                                        <TabsTrigger key={item.key} value={item.key}>
                                            {item.label}
                                        </TabsTrigger>
                                    ))}
                                </TabsList>
                            </Tabs>

                            <Table>
                                <TableHeader>
                                    {tab === 'login' ? (
                                        <TableRow>
                                            <TableHead>时间</TableHead>
                                            <TableHead>用户名</TableHead>
                                            <TableHead>IP</TableHead>
                                            <TableHead>登录方式</TableHead>
                                            <TableHead>状态</TableHead>
                                            <TableHead>失败原因</TableHead>
                                        </TableRow>
                                    ) : (
                                        <TableRow>
                                            <TableHead>时间</TableHead>
                                            <TableHead>类型</TableHead>
                                            <TableHead>模块 / 动作</TableHead>
                                            <TableHead>对象</TableHead>
                                            <TableHead>操作人</TableHead>
                                            <TableHead>IP</TableHead>
                                            <TableHead>摘要</TableHead>
                                            <TableHead>操作</TableHead>
                                        </TableRow>
                                    )}
                                </TableHeader>
                                <TableBody>
                                    {isLoading && (
                                        <TableRow>
                                            <TableCell colSpan={columnCount} className="text-center text-muted-foreground">
                                                加载中…
                                            </TableCell>
                                        </TableRow>
                                    )}
                                    {!isLoading && list.length === 0 && (
                                        <TableRow>
                                            <TableCell colSpan={columnCount} className="text-center text-muted-foreground">
                                                暂无日志
                                            </TableCell>
                                        </TableRow>
                                    )}
                                    {!isLoading &&
                                        list.map((row) =>
                                            isLoginLog(row) ? (
                                                <TableRow key={`login-${row.id}`}>
                                                    <TableCell>{formatTime(String(row.createdAt))}</TableCell>
                                                    <TableCell>{row.userName.length > 0 ? row.userName : '-'}</TableCell>
                                                    <TableCell>{row.ip ?? '-'}</TableCell>
                                                    <TableCell>{row.loginType === 'WECHAT' ? '微信' : '密码'}</TableCell>
                                                    <TableCell>
                                                        <Badge variant={row.status === 'SUCCESS' ? 'default' : 'destructive'}>
                                                            {row.status === 'SUCCESS' ? '成功' : '失败'}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell className="max-w-48 truncate">{row.failureReason ?? '-'}</TableCell>
                                                </TableRow>
                                            ) : (
                                                <TableRow key={`log-${row.id}`}>
                                                    <TableCell className="whitespace-nowrap text-xs">
                                                        {formatTime(row.createdAt)}
                                                    </TableCell>
                                                    <TableCell>
                                                        <Badge variant={row.type === 'error' ? 'destructive' : 'secondary'}>
                                                            {TYPE_LABELS[row.type]}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell className="font-mono text-xs">
                                                        {row.module || '-'}
                                                        {row.action.length > 0 ? ` / ${row.action}` : ''}
                                                    </TableCell>
                                                    <TableCell className="text-xs">{row.targetId ?? '-'}</TableCell>
                                                    <TableCell className="text-xs">
                                                        {row.userName ?? row.userId ?? '-'}
                                                    </TableCell>
                                                    <TableCell className="text-xs">{row.ip ?? '-'}</TableCell>
                                                    <TableCell className="max-w-48 truncate text-xs">
                                                        {row.message.length > 0 ? row.message : '-'}
                                                    </TableCell>
                                                    <TableCell>
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            onClick={() => openDetail(row.id)}
                                                        >
                                                            详情
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            ),
                                        )}
                                </TableBody>
                            </Table>

                            <div className="flex items-center justify-between text-sm">
                                <span className="text-muted-foreground">
                                    共 {total} 条，第 {page} / {totalPages} 页
                                </span>
                                <div className="flex gap-2">
                                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                                        上一页
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={page >= totalPages}
                                        onClick={() => setPage(page + 1)}
                                    >
                                        下一页
                                    </Button>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>
                <OperationLogDetailDialog
                    open={isDetailOpen}
                    detail={detail}
                    isLoading={isDetailLoading}
                    error={detailError}
                    onClose={closeDetail}
                />
            </AppContent>
        </AppPage>
    )
}
