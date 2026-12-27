/**
 * 内容审核与风控页：敏感词检测、内容审核队列与风控告警处理。
 * 复用约定：服务端数据经 moderationService 与 TanStack Query 管理，写权限按 content:update 判定。
 * 关键约束：审核与告警处理身份由服务端会话推导；敏感词命中结果仅管理面可见。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactElement } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PermissionCode } from '@packages/contracts'
import { moderationService } from '../../services/moderation.service'

export default function ModerationPage(): ReactElement {
    const queryClient = useQueryClient()
    const permissionKeys = useMemo(() => getPermissionKeys(), [])
    const canWrite = permissionKeys.includes(PermissionCode.CONTENT_UPDATE)
    const [checkText, setCheckText] = useState('')

    const auditsQuery = useQuery({
        queryKey: ['content-moderation', 'audits'],
        queryFn: () => moderationService.listAudits(),
    })
    const alertsQuery = useQuery({
        queryKey: ['content-moderation', 'alerts'],
        queryFn: () => moderationService.listRiskAlerts(),
    })
    const checkMutation = useMutation({
        mutationFn: () => moderationService.checkSensitiveText(checkText.trim()),
    })
    const auditMutation = useMutation({
        mutationFn: (input: { id: number; status: 1 | 2 }) => moderationService.decideAudit(input),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ['content-moderation'] })
        },
    })
    const alertMutation = useMutation({
        mutationFn: (id: number) => moderationService.handleRiskAlert(id),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ['content-moderation', 'alerts'] })
        },
    })
    const errorMessage = [
        checkMutation.error,
        auditsQuery.error,
        alertsQuery.error,
        auditMutation.error,
        alertMutation.error,
    ].find((error) => error instanceof Error)

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>敏感词与风控</AppTitle>
                <AppDescription>检测内容敏感词、审核待处理内容并记录与处理风控告警</AppDescription>
            </AppHeader>
            {errorMessage !== undefined && (
                <AppMessage title={errorMessage instanceof Error ? errorMessage.message : ''} variant="destructive" />
            )}
            <AppContent>
                <div className="flex flex-col gap-6">
                    <div className="flex flex-col gap-2 rounded-lg border p-4">
                        <h2 className="text-sm font-semibold">敏感词检测</h2>
                        <div className="flex gap-2">
                            <Input
                                placeholder="输入待检测文本"
                                value={checkText}
                                onChange={(event) => setCheckText(event.target.value)}
                            />
                            <Button
                                disabled={!canWrite || checkText.trim() === '' || checkMutation.isPending}
                                onClick={() => checkMutation.mutate()}
                            >
                                检测
                            </Button>
                        </div>
                        {checkMutation.data !== undefined && (
                            <p className="text-sm text-muted-foreground">
                                结果：{checkMutation.data.level} · 命中 {checkMutation.data.hits.length} 词
                            </p>
                        )}
                    </div>
                    <div className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">内容审核队列</h2>
                        {auditsQuery.isLoading ? (
                            <Skeleton className="h-8 w-full" />
                        ) : (auditsQuery.data?.items.length ?? 0) === 0 ? (
                            <p className="py-4 text-center text-sm text-muted-foreground">暂无审核申请</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-16">ID</TableHead>
                                        <TableHead className="w-24">类型</TableHead>
                                        <TableHead className="w-20">对象</TableHead>
                                        <TableHead className="w-28">提交人</TableHead>
                                        <TableHead className="w-24">状态</TableHead>
                                        <TableHead>操作</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {auditsQuery.data?.items.map((row) => (
                                        <TableRow key={row.id}>
                                            <TableCell>{row.id}</TableCell>
                                            <TableCell>{row.refType}</TableCell>
                                            <TableCell>{row.refId}</TableCell>
                                            <TableCell>{row.submitBy ?? '-'}</TableCell>
                                            <TableCell>{row.status === 0 ? '待审核' : row.status === 1 ? '通过' : '拒绝'}</TableCell>
                                            <TableCell>
                                                {row.status === 0 && canWrite ? (
                                                    <div className="flex gap-2">
                                                        <Button
                                                            size="sm"
                                                            disabled={auditMutation.isPending}
                                                            onClick={() => auditMutation.mutate({ id: row.id, status: 1 })}
                                                        >
                                                            通过
                                                        </Button>
                                                        <Button
                                                            size="sm"
                                                            variant="destructive"
                                                            disabled={auditMutation.isPending}
                                                            onClick={() => auditMutation.mutate({ id: row.id, status: 2 })}
                                                        >
                                                            拒绝
                                                        </Button>
                                                    </div>
                                                ) : (
                                                    '-'
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </div>
                    <div className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">风控告警</h2>
                        {alertsQuery.isLoading ? (
                            <Skeleton className="h-8 w-full" />
                        ) : (alertsQuery.data?.items.length ?? 0) === 0 ? (
                            <p className="py-4 text-center text-sm text-muted-foreground">暂无风控告警</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-16">ID</TableHead>
                                        <TableHead className="w-24">规则</TableHead>
                                        <TableHead className="w-28">对象</TableHead>
                                        <TableHead>摘要</TableHead>
                                        <TableHead className="w-24">状态</TableHead>
                                        <TableHead>操作</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {alertsQuery.data?.items.map((row) => (
                                        <TableRow key={row.id}>
                                            <TableCell>{row.id}</TableCell>
                                            <TableCell>{row.ruleId}</TableCell>
                                            <TableCell>
                                                {row.subjectType}:{row.subjectId}
                                            </TableCell>
                                            <TableCell className="max-w-64 truncate font-mono text-xs">
                                                {JSON.stringify(row.detailJson)}
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant={row.status === 0 ? 'destructive' : 'secondary'}>
                                                    {row.status === 0 ? '待处理' : '已处理'}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>
                                                {row.status === 0 && canWrite ? (
                                                    <Button
                                                        size="sm"
                                                        disabled={alertMutation.isPending}
                                                        onClick={() => alertMutation.mutate(row.id)}
                                                    >
                                                        标记处理
                                                    </Button>
                                                ) : (
                                                    '-'
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </div>
                </div>
            </AppContent>
        </AppPage>
    )
}
