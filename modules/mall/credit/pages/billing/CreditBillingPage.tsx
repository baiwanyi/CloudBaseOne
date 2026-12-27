/**
 * 积分计费页：展示可用/冻结/本月已用积分，编辑不足策略与单价倍率，并查看单价目录与加量包。
 * 复用约定：数据与提交由 useCreditBilling 提供；开关、选择与文本域复用 shadcn 组件；写权限由会话权限键判断。
 * 关键约束：仅具备 credit:manage 的会话可保存策略；倍率输入为 JSON 对象；价格按分换算为元展示。
 */
'use client'

import { useMemo, type ReactElement } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Switch } from '@components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Textarea } from '@components/ui/textarea'
import { useCreditBilling } from './hook/useCreditBilling'
import {
    CREDIT_SHORTFALL_LABELS,
    CreditPermission,
    type CreditShortfallStrategy,
} from '../../../../../cloudfunctions/credit/credit.contracts'

const STRATEGY_ENTRIES = Object.entries(CREDIT_SHORTFALL_LABELS) as Array<[CreditShortfallStrategy, string]>

function formatCredits(value: number): string {
    return value.toLocaleString('zh-CN')
}

export default function CreditBillingPage(): ReactElement {
    const {
        balance,
        catalog,
        packs,
        isLoading,
        error,
        refresh,
        form,
        updateForm,
        formError,
        isSaving,
        handleSave,
    } = useCreditBilling()
    const canManage = useMemo(() => getPermissionKeys().includes(CreditPermission.MANAGE), [])

    const handleStrategyChange = (next: string | null): void => {
        if (next === 'STRICT' || next === 'GRACE' || next === 'DEGRADED') updateForm({ shortfallStrategy: next })
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>积分计费</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={refresh}>
                        刷新
                    </Button>
                </AppAction>
                <AppDescription>租户计费积分余额、不足策略与功能单价配置；积分仅用于功能计量，不可提现</AppDescription>
            </AppHeader>
            {error !== null && <AppMessage title={error} variant="destructive" />}
            <AppContent>
                <div className="grid gap-4 md:grid-cols-3">
                    <Card>
                        <CardHeader>
                            <CardTitle>可用积分</CardTitle>
                        </CardHeader>
                        <CardContent>
                            {isLoading ? (
                                <Skeleton className="h-8 w-24" />
                            ) : (
                                <p className="text-2xl font-semibold">{formatCredits(balance?.available ?? 0)}</p>
                            )}
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader>
                            <CardTitle>冻结积分</CardTitle>
                        </CardHeader>
                        <CardContent>
                            {isLoading ? (
                                <Skeleton className="h-8 w-24" />
                            ) : (
                                <p className="text-2xl font-semibold">{formatCredits(balance?.frozen ?? 0)}</p>
                            )}
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader>
                            <CardTitle>本月已用</CardTitle>
                        </CardHeader>
                        <CardContent>
                            {isLoading ? (
                                <Skeleton className="h-8 w-24" />
                            ) : (
                                <p className="text-2xl font-semibold">
                                    {formatCredits(balance?.consumedThisMonth ?? 0)}
                                </p>
                            )}
                        </CardContent>
                    </Card>
                </div>

                <Card>
                    <CardHeader>
                        <CardTitle>不足策略</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        {isLoading ? (
                            <Skeleton className="h-24 w-full" />
                        ) : (
                            <>
                                <label className="flex items-center justify-between text-sm">
                                    <span>启用积分计费（关闭后业务调用不计费）</span>
                                    <Switch
                                        checked={form.enabled}
                                        disabled={!canManage || isSaving}
                                        onCheckedChange={(checked: boolean) => updateForm({ enabled: checked })}
                                    />
                                </label>
                                <div className="grid gap-3 md:grid-cols-2">
                                    <label className="text-sm">
                                        余额不足策略
                                        <Select value={form.shortfallStrategy} onValueChange={handleStrategyChange}>
                                            <SelectTrigger className="mt-1">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {STRATEGY_ENTRIES.map(([key, label]) => (
                                                    <SelectItem key={key} value={key}>
                                                        {label}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </label>
                                    <label className="text-sm">
                                        透支额度（仅允许透支策略生效）
                                        <Input
                                            className="mt-1"
                                            value={form.overdraftLimit}
                                            inputMode="numeric"
                                            disabled={!canManage}
                                            onChange={(event) => updateForm({ overdraftLimit: event.target.value })}
                                        />
                                    </label>
                                    <label className="text-sm md:col-span-2">
                                        预警阈值（1~100 逗号分隔，最多 10 个）
                                        <Input
                                            className="mt-1"
                                            value={form.alertThresholdsText}
                                            disabled={!canManage}
                                            onChange={(event) => updateForm({ alertThresholdsText: event.target.value })}
                                        />
                                    </label>
                                    <label className="text-sm md:col-span-2">
                                        单价倍率（JSON 对象，键为事件类型，值 0.1~10）
                                        <Textarea
                                            className="mt-1 min-h-24 font-mono text-xs"
                                            value={form.priceMultipliersText}
                                            disabled={!canManage}
                                            onChange={(event) =>
                                                updateForm({ priceMultipliersText: event.target.value })
                                            }
                                        />
                                    </label>
                                </div>
                                {formError !== null && <p className="text-sm text-destructive">{formError}</p>}
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-xs text-muted-foreground">
                                        {canManage
                                            ? '仅具备 credit:manage 权限的会话可保存策略'
                                            : '当前会话无策略修改权限（credit:manage）'}
                                    </span>
                                    <Button disabled={!canManage || isSaving} onClick={() => void handleSave()}>
                                        {isSaving ? '保存中...' : '保存策略'}
                                    </Button>
                                </div>
                            </>
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>功能单价目录</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>事件类型</TableHead>
                                    <TableHead>基础积分/单位</TableHead>
                                    <TableHead>复杂度系数</TableHead>
                                    <TableHead>状态</TableHead>
                                    <TableHead>更新时间</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {catalog.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={5} className="text-center text-muted-foreground">
                                            暂无单价目录
                                        </TableCell>
                                    </TableRow>
                                )}
                                {catalog.map((item) => (
                                    <TableRow key={item.eventType}>
                                        <TableCell className="font-mono text-xs">{item.eventType}</TableCell>
                                        <TableCell>{formatCredits(item.baseCredits)}</TableCell>
                                        <TableCell>{(item.complexityFactorMilli / 1000).toFixed(2)}</TableCell>
                                        <TableCell>
                                            <Badge variant={item.status === 1 ? 'default' : 'secondary'}>
                                                {item.status === 1 ? '启用' : '停用'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="text-xs">{item.updatedAt}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>加量包目录</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>编码</TableHead>
                                    <TableHead>名称</TableHead>
                                    <TableHead>积分数</TableHead>
                                    <TableHead>价格</TableHead>
                                    <TableHead>有效期</TableHead>
                                    <TableHead>适用档位</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {packs.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={6} className="text-center text-muted-foreground">
                                            暂无加量包
                                        </TableCell>
                                    </TableRow>
                                )}
                                {packs.map((item) => (
                                    <TableRow key={item.code}>
                                        <TableCell className="font-mono text-xs">{item.code}</TableCell>
                                        <TableCell>{item.name}</TableCell>
                                        <TableCell>{formatCredits(item.amount)}</TableCell>
                                        <TableCell>¥{(item.priceCents / 100).toFixed(2)}</TableCell>
                                        <TableCell>{item.validityDays} 天</TableCell>
                                        <TableCell>{item.minTier.length > 0 ? item.minTier : '-'}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
            </AppContent>
        </AppPage>
    )
}
