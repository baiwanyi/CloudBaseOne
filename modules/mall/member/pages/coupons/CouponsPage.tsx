/**
 * 优惠券管理页：维护券模板、手动发放与查看领取/核销/回退/过期统计。
 * 复用约定：表单经 react-hook-form + zod 校验，服务端数据经 couponService 与 TanStack Query 管理。
 * 关键约束：写操作按 coupon:manage 判定；核销抵扣金额由服务端重算，前端仅配置模板与发放。
 */
'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactElement } from 'react'
import { useForm } from 'react-hook-form'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { formatCentsToYuan } from '@packages/fn/amount'
import {
    TEMPLATE_STATUS_LABELS,
    TEMPLATE_TYPE_LABELS,
    issueFormSchema,
    templateFormSchema,
    type IssueFormValues,
    type TemplateFormValues,
} from './Coupons.types'
import { CouponPermission } from '../../../../../cloudfunctions/member/member.contracts'
import { couponService } from '../../services/coupon.service'

const DEFAULT_TEMPLATE: TemplateFormValues = {
    type: 'FULL_REDUCTION',
    name: '',
    valueCents: 0,
    discountRate: '1.0000',
    minAmountCents: 0,
    totalCount: 100,
    perUserLimit: 1,
    startAt: '2026-01-01T00:00:00Z',
    endAt: '2027-01-01T00:00:00Z',
    status: 1,
}

interface IssueDialogProps {
    readonly templateId: number | null
    readonly onClose: () => void
    readonly onSubmit: (input: IssueFormValues) => void
    readonly isPending: boolean
}

function IssueCouponDialog({ templateId, onClose, onSubmit, isPending }: IssueDialogProps): ReactElement {
    const form = useForm<IssueFormValues>({
        resolver: zodResolver(issueFormSchema),
        defaultValues: { templateId: templateId ?? 0, customerId: 0, receiveBatch: '' },
    })
    return (
        <Dialog
            open={templateId !== null}
            onOpenChange={(next) => {
                if (!next) onClose()
            }}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>手动发放优惠券</DialogTitle>
                    <DialogDescription>幂等批次用于避免重复发放，同一顾客与模板仅发放一次</DialogDescription>
                </DialogHeader>
                <form className="flex flex-col gap-3" onSubmit={form.handleSubmit(onSubmit)}>
                    <Input type="hidden" {...form.register('templateId', { valueAsNumber: true })} />
                    <Input
                        type="number"
                        min={1}
                        placeholder="顾客 ID"
                        {...form.register('customerId', { valueAsNumber: true })}
                    />
                    {form.formState.errors.customerId !== undefined && (
                        <p className="text-xs text-destructive">{form.formState.errors.customerId.message}</p>
                    )}
                    <Input placeholder="幂等批次，如 issue-20261226-1" {...form.register('receiveBatch')} />
                    {form.formState.errors.receiveBatch !== undefined && (
                        <p className="text-xs text-destructive">{form.formState.errors.receiveBatch.message}</p>
                    )}
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>
                            取消
                        </Button>
                        <Button type="submit" disabled={isPending}>
                            {isPending ? '发放中...' : '确认发放'}
                        </Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export default function CouponsPage(): ReactElement {
    const queryClient = useQueryClient()
    const permissionKeys = useMemo(() => getPermissionKeys(), [])
    const canManage = permissionKeys.includes(CouponPermission.MANAGE)
    const [issueTemplateId, setIssueTemplateId] = useState<number | null>(null)
    const form = useForm<TemplateFormValues>({
        resolver: zodResolver(templateFormSchema),
        defaultValues: DEFAULT_TEMPLATE,
    })
    const templatesQuery = useQuery({
        queryKey: ['coupon', 'template', 'list'],
        queryFn: () => couponService.listTemplates(),
    })
    const statsQuery = useQuery({
        queryKey: ['coupon', 'stats'],
        queryFn: () => couponService.stats(),
    })
    const invalidate = (): void => {
        void queryClient.invalidateQueries({ queryKey: ['coupon'] })
    }
    const upsertMutation = useMutation({
        mutationFn: (input: TemplateFormValues) => couponService.upsertTemplate(input),
        onSuccess: () => {
            form.reset(DEFAULT_TEMPLATE)
            invalidate()
        },
    })
    const issueMutation = useMutation({
        mutationFn: (input: IssueFormValues) => couponService.issue(input),
        onSuccess: () => {
            setIssueTemplateId(null)
            invalidate()
        },
    })
    const errorMessage =
        templatesQuery.error instanceof Error
            ? templatesQuery.error.message
            : statsQuery.error instanceof Error
              ? statsQuery.error.message
              : upsertMutation.error instanceof Error
                ? upsertMutation.error.message
                : issueMutation.error instanceof Error
                  ? issueMutation.error.message
                  : null

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>优惠券管理</AppTitle>
                <AppDescription>配置满减、折扣、新人券与包邮券模板，手动发放并跟踪领取与核销统计</AppDescription>
            </AppHeader>
            {errorMessage !== null && <AppMessage title={errorMessage} variant="destructive" />}
            <AppContent>
                <div className="flex flex-col gap-4">
                    <div className="grid gap-3 sm:grid-cols-4">
                        {[
                            ['累计领取', statsQuery.data?.totalReceived ?? 0],
                            ['已核销', statsQuery.data?.totalUsed ?? 0],
                            ['退款回退', statsQuery.data?.totalRefunded ?? 0],
                            ['已过期', statsQuery.data?.totalExpired ?? 0],
                        ].map(([label, value]) => (
                            <Card key={String(label)}>
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-sm text-muted-foreground">{label}</CardTitle>
                                </CardHeader>
                                <CardContent className="text-2xl font-semibold">{value}</CardContent>
                            </Card>
                        ))}
                    </div>
                    {canManage && (
                        <form className="grid gap-3 rounded-lg border p-4 md:grid-cols-4" onSubmit={form.handleSubmit((v) => upsertMutation.mutate(v))}>
                            <Select
                                value={form.watch('type')}
                                onValueChange={(next) => {
                                    if (next !== null) form.setValue('type', next as TemplateFormValues['type'])
                                }}
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {Object.entries(TEMPLATE_TYPE_LABELS).map(([value, label]) => (
                                        <SelectItem key={value} value={value}>
                                            {label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Input placeholder="模板名称" {...form.register('name')} />
                            <Input type="number" min={0} placeholder="面值(分)" {...form.register('valueCents', { valueAsNumber: true })} />
                            <Input type="number" min={0} placeholder="门槛(分)" {...form.register('minAmountCents', { valueAsNumber: true })} />
                            <Input type="number" min={1} placeholder="发行总量" {...form.register('totalCount', { valueAsNumber: true })} />
                            <Input type="number" min={1} placeholder="每人限领" {...form.register('perUserLimit', { valueAsNumber: true })} />
                            <Input placeholder="开始时间 UTC" {...form.register('startAt')} />
                            <Input placeholder="结束时间 UTC" {...form.register('endAt')} />
                            <Input placeholder="场景码(可选)" {...form.register('sceneCode')} />
                            <Button type="submit" disabled={upsertMutation.isPending}>
                                {upsertMutation.isPending ? '保存中...' : '保存模板'}
                            </Button>
                            {Object.values(form.formState.errors)[0]?.message !== undefined && (
                                <p className="text-xs text-destructive md:col-span-3">
                                    {Object.values(form.formState.errors)[0]?.message}
                                </p>
                            )}
                        </form>
                    )}
                    {templatesQuery.isLoading ? (
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-8 w-full" />
                            <Skeleton className="h-8 w-full" />
                        </div>
                    ) : (templatesQuery.data?.items.length ?? 0) === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">暂无优惠券模板</p>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>名称</TableHead>
                                    <TableHead>类型</TableHead>
                                    <TableHead>面值/折扣</TableHead>
                                    <TableHead>门槛</TableHead>
                                    <TableHead>库存</TableHead>
                                    <TableHead>领取/核销</TableHead>
                                    <TableHead>状态</TableHead>
                                    <TableHead>操作</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {templatesQuery.data?.items.map((row) => (
                                    <TableRow key={row.id}>
                                        <TableCell>{row.name}</TableCell>
                                        <TableCell>{TEMPLATE_TYPE_LABELS[row.type]}</TableCell>
                                        <TableCell>
                                            {row.type === 'DISCOUNT'
                                                ? `${row.discountRate}`
                                                : `¥${formatCentsToYuan(row.valueCents)}`}
                                        </TableCell>
                                        <TableCell>¥{formatCentsToYuan(row.minAmountCents)}</TableCell>
                                        <TableCell>{row.remainCount}/{row.totalCount}</TableCell>
                                        <TableCell>{row.receivedCount}/{row.usedCount}</TableCell>
                                        <TableCell>
                                            <Badge variant={row.status === 1 ? 'default' : 'secondary'}>
                                                {TEMPLATE_STATUS_LABELS[row.status]}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>
                                            {canManage && row.status === 1 ? (
                                                <Button variant="outline" size="sm" onClick={() => setIssueTemplateId(row.id)}>
                                                    发放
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
                <IssueCouponDialog
                    templateId={issueTemplateId}
                    onClose={() => setIssueTemplateId(null)}
                    onSubmit={(input) => issueMutation.mutate({ ...input, templateId: issueTemplateId ?? 0 })}
                    isPending={issueMutation.isPending}
                />
            </AppContent>
        </AppPage>
    )
}
