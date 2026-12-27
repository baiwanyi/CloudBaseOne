/**
 * 场景代理与接龙页：展示场景访问统计、代理商与等级、提现审核队列及接龙活动进度。
 * 复用约定：服务端数据经 growthService 与 TanStack Query 管理，写权限按 promotion:manage 判定。
 * 关键约束：提现审核身份由服务端会话推导；金额与佣金比例按整数分与千分比展示。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, type ReactElement } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { formatCentsToYuan } from '@packages/fn/amount'
import { MarketingPermission } from '../../../../../cloudfunctions/marketing/marketing.contracts'
import { growthService } from '../../services/growth.service'

const STATUS_LABELS: Readonly<Record<0 | 1 | 2, string>> = {
    0: '待审核',
    1: '已通过',
    2: '已拒绝',
}

export default function GrowthPage(): ReactElement {
    const queryClient = useQueryClient()
    const permissionKeys = useMemo(() => getPermissionKeys(), [])
    const canManage = permissionKeys.includes(MarketingPermission.MANAGE)
    const statsQuery = useQuery({ queryKey: ['growth', 'scene-stats'], queryFn: () => growthService.sceneStats() })
    const levelsQuery = useQuery({ queryKey: ['growth', 'agent-levels'], queryFn: () => growthService.agentLevels() })
    const agentsQuery = useQuery({ queryKey: ['growth', 'agents'], queryFn: () => growthService.agents() })
    const withdrawsQuery = useQuery({ queryKey: ['growth', 'withdraws'], queryFn: () => growthService.withdraws() })
    const collectionsQuery = useQuery({ queryKey: ['growth', 'collections'], queryFn: () => growthService.collections() })
    const auditMutation = useMutation({
        mutationFn: (input: { id: number; approved: boolean }) => growthService.auditWithdraw(input),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ['growth', 'withdraws'] })
        },
    })
    const errorMessage = [
        statsQuery.error,
        levelsQuery.error,
        agentsQuery.error,
        withdrawsQuery.error,
        collectionsQuery.error,
        auditMutation.error,
    ].find((error) => error instanceof Error)

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>场景代理与接龙</AppTitle>
                <AppDescription>查看场景访问统计、代理商等级与团队、提现审核队列及收款接龙进度</AppDescription>
            </AppHeader>
            {errorMessage !== undefined && (
                <AppMessage title={errorMessage instanceof Error ? errorMessage.message : ''} variant="destructive" />
            )}
            <AppContent>
                <div className="flex flex-col gap-6">
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">场景访问统计</h2>
                        {statsQuery.isLoading ? (
                            <Skeleton className="h-8 w-full" />
                        ) : (statsQuery.data?.items.length ?? 0) === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无场景访问记录</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>日期</TableHead>
                                        <TableHead>场景码</TableHead>
                                        <TableHead>访问数</TableHead>
                                        <TableHead>订单数</TableHead>
                                        <TableHead>成交额</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {statsQuery.data?.items.map((row) => (
                                        <TableRow key={`${row.statDate}-${row.sceneCode}`}>
                                            <TableCell>{row.statDate}</TableCell>
                                            <TableCell className="font-mono text-xs">{row.sceneCode}</TableCell>
                                            <TableCell>{row.visitCount}</TableCell>
                                            <TableCell>{row.orderCount}</TableCell>
                                            <TableCell>¥{formatCentsToYuan(row.amountCents)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </section>
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">代理商等级与主体</h2>
                        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                            {levelsQuery.data?.items.map((level) => (
                                <span key={level.id} className="rounded border px-2 py-1">
                                    {level.name}：{level.commissionRateMilli}‰
                                </span>
                            ))}
                        </div>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-20">ID</TableHead>
                                    <TableHead>编号</TableHead>
                                    <TableHead>名称</TableHead>
                                    <TableHead>等级</TableHead>
                                    <TableHead>状态</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {agentsQuery.data?.items.map((row) => (
                                    <TableRow key={row.id}>
                                        <TableCell>{row.id}</TableCell>
                                        <TableCell className="font-mono text-xs">{row.agentNo}</TableCell>
                                        <TableCell>{row.name}</TableCell>
                                        <TableCell>{row.levelId ?? '-'}</TableCell>
                                        <TableCell>{row.status === 1 ? '启用' : '停用'}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </section>
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">提现审核队列</h2>
                        {(withdrawsQuery.data?.items.length ?? 0) === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无提现申请</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-16">ID</TableHead>
                                        <TableHead>代理商</TableHead>
                                        <TableHead>金额</TableHead>
                                        <TableHead>提交人</TableHead>
                                        <TableHead className="w-24">状态</TableHead>
                                        <TableHead>操作</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {withdrawsQuery.data?.items.map((row) => (
                                        <TableRow key={row.id}>
                                            <TableCell>{row.id}</TableCell>
                                            <TableCell>{row.agentName}（{row.agentNo}）</TableCell>
                                            <TableCell>¥{formatCentsToYuan(row.amountCents)}</TableCell>
                                            <TableCell>{row.applyBy ?? '-'}</TableCell>
                                            <TableCell>
                                                <Badge variant={row.status === 2 ? 'destructive' : 'default'}>
                                                    {STATUS_LABELS[row.status]}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>
                                                {row.status === 0 && canManage ? (
                                                    <div className="flex gap-2">
                                                        <Button
                                                            size="sm"
                                                            disabled={auditMutation.isPending}
                                                            onClick={() => auditMutation.mutate({ id: row.id, approved: true })}
                                                        >
                                                            通过
                                                        </Button>
                                                        <Button
                                                            size="sm"
                                                            variant="destructive"
                                                            disabled={auditMutation.isPending}
                                                            onClick={() => auditMutation.mutate({ id: row.id, approved: false })}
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
                    </section>
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">收款接龙</h2>
                        {(collectionsQuery.data?.items.length ?? 0) === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无接龙活动</p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>活动</TableHead>
                                        <TableHead>目标金额</TableHead>
                                        <TableHead>已收金额</TableHead>
                                        <TableHead>状态</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {collectionsQuery.data?.items.map((row) => (
                                        <TableRow key={row.id}>
                                            <TableCell>{row.title}</TableCell>
                                            <TableCell>¥{formatCentsToYuan(row.targetAmountCents)}</TableCell>
                                            <TableCell>¥{formatCentsToYuan(row.collectedCents)}</TableCell>
                                            <TableCell>{row.status === 0 ? '进行中' : row.status === 1 ? '已结束' : '已取消'}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </section>
                </div>
            </AppContent>
        </AppPage>
    )
}
