/**
 * 客服控制台页：查看题库命中统计、会话三级路由与消息记录。
 * 复用约定：服务端数据经 csService 与 TanStack Query 管理，点击会话按需加载消息。
 * 关键约束：页面只读，不暴露 AI 调用详情与微信客服账号凭据。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState, type ReactElement } from 'react'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { csService } from '../../services/cs.service'

const ROUTE_LABELS: Readonly<Record<string, string>> = {
    FAQ: '题库',
    AI: 'AI',
    HUMAN: '人工',
}

export default function ConsolePage(): ReactElement {
    const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null)
    const faqQuery = useQuery({ queryKey: ['cs', 'faq'], queryFn: () => csService.faqList() })
    const sessionsQuery = useQuery({ queryKey: ['cs', 'sessions'], queryFn: () => csService.sessions() })
    const messagesQuery = useQuery({
        queryKey: ['cs', 'messages', selectedSessionId],
        queryFn: () => csService.messages(selectedSessionId ?? 0),
        enabled: selectedSessionId !== null,
    })
    const errorMessage = [faqQuery.error, sessionsQuery.error, messagesQuery.error].find(
        (error) => error instanceof Error,
    )

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>客服题库与会话</AppTitle>
                <AppDescription>查看题库命中统计、会话三级路由与消息记录</AppDescription>
            </AppHeader>
            {errorMessage !== undefined && (
                <AppMessage title={errorMessage instanceof Error ? errorMessage.message : ''} variant="destructive" />
            )}
            <AppContent>
                <div className="flex flex-col gap-6">
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">题库与命中统计</h2>
                        {faqQuery.isLoading ? (
                            <Skeleton className="h-8 w-full" />
                        ) : (faqQuery.data?.items.length ?? 0) === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无题库条目</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>问题</TableHead>
                                        <TableHead>答案</TableHead>
                                        <TableHead className="w-24">命中次数</TableHead>
                                        <TableHead className="w-24">状态</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {faqQuery.data?.items.map((row) => (
                                        <TableRow key={row.id}>
                                            <TableCell>{row.question}</TableCell>
                                            <TableCell className="max-w-96 truncate">{row.answer}</TableCell>
                                            <TableCell>{row.hitCount}</TableCell>
                                            <TableCell>{row.status === 1 ? '启用' : '停用'}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </section>
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">会话记录</h2>
                        {(sessionsQuery.data?.items.length ?? 0) === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无客服会话</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-16">ID</TableHead>
                                        <TableHead>渠道</TableHead>
                                        <TableHead>路由</TableHead>
                                        <TableHead>状态</TableHead>
                                        <TableHead>创建时间</TableHead>
                                        <TableHead>操作</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {sessionsQuery.data?.items.map((row) => (
                                        <TableRow key={row.id}>
                                            <TableCell>{row.id}</TableCell>
                                            <TableCell>{row.channel}</TableCell>
                                            <TableCell>
                                                <Badge variant={row.routeLevel === 'HUMAN' ? 'destructive' : 'default'}>
                                                    {ROUTE_LABELS[row.routeLevel] ?? row.routeLevel}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>{row.status === 0 ? '开放' : row.status === 1 ? '已转人工' : '已关闭'}</TableCell>
                                            <TableCell className="text-xs">{row.createdAt}</TableCell>
                                            <TableCell>
                                                <Button variant="outline" size="sm" onClick={() => setSelectedSessionId(row.id)}>
                                                    查看消息
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </section>
                    {selectedSessionId !== null && (
                        <section className="flex flex-col gap-2">
                            <h2 className="text-sm font-semibold">会话 #{selectedSessionId} 消息</h2>
                            {(messagesQuery.data?.items.length ?? 0) === 0 ? (
                                <p className="text-sm text-muted-foreground">暂无消息</p>
                            ) : (
                                <div className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
                                    {messagesQuery.data?.items.map((row) => (
                                        <div key={row.id}>
                                            <strong>{row.sender}</strong>（{ROUTE_LABELS[row.routeLevel] ?? row.routeLevel}）：{row.content}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </section>
                    )}
                </div>
            </AppContent>
        </AppPage>
    )
}
