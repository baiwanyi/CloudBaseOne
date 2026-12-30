/**
 * 日志表格：按页签渲染登录流水或系统日志，并展示加载与空态。
 * 复用约定：由 LoggingPage 注入列表与详情回调，页签、类型文案与时间格式化复用 Logging.types。
 * 关键约束：仅展示服务端白名单 DTO，不直接访问数据库；详情入口只对系统日志开放。
 */
'use client'

import { type ReactElement } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import type { LogTabType, LoginLogDto, OperationLogDto } from '@packages/contracts'
import { formatLogTime, isLoginLog, LOG_TABS, LOG_TYPE_LABELS } from '../Logging.types'

interface LoggingTableProps {
    tab: LogTabType
    list: readonly OperationLogDto[] | readonly LoginLogDto[]
    isLoading: boolean
    onTabChange: (tab: LogTabType) => void
    onOpenDetail: (id: number) => void
}

export const LoggingTable = ({ tab, list, isLoading, onTabChange, onOpenDetail }: LoggingTableProps): ReactElement => {
    const columnCount = tab === 'login' ? 6 : 8
    const handleTabValueChange = (value: string): void => {
        const nextTab = LOG_TABS.find((item) => item.key === value)?.key
        if (nextTab !== undefined) onTabChange(nextTab)
    }

    return (
        <>
            <Tabs value={tab} onValueChange={handleTabValueChange}>
                <TabsList>
                    {LOG_TABS.map((item) => (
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
                                    <TableCell>{formatLogTime(String(row.createdAt))}</TableCell>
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
                                        {formatLogTime(row.createdAt)}
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant={row.type === 'error' ? 'destructive' : 'secondary'}>
                                            {LOG_TYPE_LABELS[row.type]}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="font-mono text-xs">
                                        {row.module || '-'}
                                        {row.action.length > 0 ? ` / ${row.action}` : ''}
                                    </TableCell>
                                    <TableCell className="text-xs">{row.targetId ?? '-'}</TableCell>
                                    <TableCell className="text-xs">{row.userName ?? row.userId ?? '-'}</TableCell>
                                    <TableCell className="text-xs">{row.ip ?? '-'}</TableCell>
                                    <TableCell className="max-w-48 truncate text-xs">
                                        {row.message.length > 0 ? row.message : '-'}
                                    </TableCell>
                                    <TableCell>
                                        <Button variant="outline" size="sm" onClick={() => onOpenDetail(row.id)}>
                                            详情
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ),
                        )}
                </TableBody>
            </Table>
        </>
    )
}
