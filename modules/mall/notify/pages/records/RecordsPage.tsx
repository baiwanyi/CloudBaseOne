/**
 * 通知记录页：按状态与关键词分页查看通知发送记录，并对失败记录执行重试。
 * 复用约定：数据与操作由 useNotifyRecords 提供，状态标签取自 notify.contracts。
 * 关键约束：重试仅对 FAILED 记录可用；页面级错误合并展示。
 */
'use client'

import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { useNotifyRecords } from './hook/useNotifyRecords'
import type { ReactElement } from 'react'
import { NOTIFICATION_STATUS_LABELS, type NotificationStatus } from '../../../../../cloudfunctions/service/notify.contracts'

export default function RecordsPage(): ReactElement {
    const {
        items,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
        statusFilter,
        setStatusFilter,
        keyword,
        setKeyword,
        handleRetry,
        isRetrying,
        handleDispatch,
        isDispatching,
        actionError,
        clearActionError,
    } = useNotifyRecords()
    const pageMessage = error ?? actionError
    const handleStatusChange = (next: string | null): void => {
        if (next === null) return
        if (next === 'PENDING' || next === 'SENT' || next === 'FAILED') {
            setStatusFilter(next as NotificationStatus)
        } else {
            setStatusFilter(undefined)
        }
    }
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>通知记录</AppTitle>
                <AppDescription>查看通知发送记录与失败原因，失败记录可重新入队等待派发</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <div className="flex flex-wrap items-center gap-2">
                    <Input
                        className="max-w-56"
                        placeholder="搜索业务键、模板或接收人..."
                        value={keyword}
                        onChange={(event) => setKeyword(event.target.value)}
                    />
                    <Select value={statusFilter ?? 'all'} onValueChange={handleStatusChange}>
                        <SelectTrigger className="w-32">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">全部状态</SelectItem>
                            <SelectItem value="PENDING">{NOTIFICATION_STATUS_LABELS.PENDING}</SelectItem>
                            <SelectItem value="SENT">{NOTIFICATION_STATUS_LABELS.SENT}</SelectItem>
                            <SelectItem value="FAILED">{NOTIFICATION_STATUS_LABELS.FAILED}</SelectItem>
                        </SelectContent>
                    </Select>
                    <Button
                        variant="outline"
                        disabled={isDispatching || isRetrying}
                        onClick={() => {
                            clearActionError()
                            handleDispatch()
                        }}
                    >
                        {isDispatching ? '派发中...' : '派发待发送'}
                    </Button>
                </div>
                {isLoading ? (
                    <Skeleton className="h-24 w-full" />
                ) : items.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">暂无通知记录</p>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>业务键</TableHead>
                                <TableHead>模板</TableHead>
                                <TableHead>接收人</TableHead>
                                <TableHead>状态</TableHead>
                                <TableHead>重试次数</TableHead>
                                <TableHead>失败原因</TableHead>
                                <TableHead>创建时间</TableHead>
                                <TableHead>发送时间</TableHead>
                                <TableHead>操作</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell className="font-mono text-xs">{item.bizKey}</TableCell>
                                    <TableCell className="font-mono text-xs">{item.templateKey}</TableCell>
                                    <TableCell className="text-xs">{item.recipient}</TableCell>
                                    <TableCell>
                                        <Badge
                                            variant={
                                                item.status === 'FAILED'
                                                    ? 'destructive'
                                                    : item.status === 'SENT'
                                                      ? 'secondary'
                                                      : 'default'
                                            }
                                        >
                                            {NOTIFICATION_STATUS_LABELS[item.status]}
                                        </Badge>
                                    </TableCell>
                                    <TableCell>{item.retryCount}</TableCell>
                                    <TableCell className="text-xs">{item.lastError ?? '-'}</TableCell>
                                    <TableCell className="whitespace-nowrap text-xs">{item.createdAt}</TableCell>
                                    <TableCell className="whitespace-nowrap text-xs">{item.sentAt ?? '-'}</TableCell>
                                    <TableCell>
                                        {item.status === 'FAILED' && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                disabled={isRetrying}
                                                onClick={() => {
                                                    clearActionError()
                                                    handleRetry(item.id)
                                                }}
                                            >
                                                重试
                                            </Button>
                                        )}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
                <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={setPage} />
            </AppContent>
        </AppPage>
    )
}
