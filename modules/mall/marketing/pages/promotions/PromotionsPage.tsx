/**
 * 营销活动页：维护满减、满折、包邮与充值赠送规则并查看命中统计。
 * 复用约定：表单经 react-hook-form + zod 校验，服务端数据经 promotionService 与 TanStack Query 管理。
 * 关键约束：写操作按 promotion:manage 判定；优惠抵扣金额由服务端结算时重算，前端仅配置规则。
 */
'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, type ReactElement } from 'react'
import { useForm } from 'react-hook-form'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { formatCentsToYuan } from '@packages/fn/amount'
import {
    PROMOTION_STATUS_LABELS,
    PROMOTION_TYPE_LABELS,
    promotionFormSchema,
    type PromotionFormValues,
} from './Promotions.types'
import { MarketingPermission, type PromotionRules } from '../../../../../cloudfunctions/marketing/marketing.contracts'
import { promotionService } from '../../services/promotion.service'

const DEFAULT_FORM: PromotionFormValues = {
    type: 'FULL_REDUCTION',
    name: '',
    minAmountCents: 10000,
    discountCents: 1000,
    discountRateMilli: 900,
    giftAmountCents: 0,
    minQuantity: 1,
    startAt: '2026-01-01T00:00:00Z',
    endAt: '2027-01-01T00:00:00Z',
    priority: 0,
    status: 2,
}

function buildRules(values: PromotionFormValues): PromotionRules {
    if (values.type === 'FULL_REDUCTION') {
        return { minAmountCents: values.minAmountCents, discountCents: values.discountCents }
    }
    if (values.type === 'FULL_DISCOUNT') {
        return {
            minAmountCents: values.minAmountCents,
            minQuantity: values.minQuantity,
            discountRateMilli: values.discountRateMilli,
        }
    }
    if (values.type === 'FREE_SHIPPING') {
        return { minAmountCents: values.minAmountCents }
    }
    return { minAmountCents: values.minAmountCents, giftAmountCents: values.giftAmountCents }
}

function describeRules(type: PromotionFormValues['type'], rules: PromotionRules): string {
    const threshold = `满 ¥${formatCentsToYuan(rules.minAmountCents ?? 0)}`
    if (type === 'FULL_REDUCTION') return `${threshold} 减 ¥${formatCentsToYuan(rules.discountCents ?? 0)}`
    if (type === 'FULL_DISCOUNT') return `${threshold} 且满 ${rules.minQuantity ?? 1} 件，折扣 ${rules.discountRateMilli ?? 1000}‰`
    if (type === 'FREE_SHIPPING') return `${threshold} 包邮`
    return `${threshold} 赠 ¥${formatCentsToYuan(rules.giftAmountCents ?? 0)}`
}

export default function PromotionsPage(): ReactElement {
    const queryClient = useQueryClient()
    const permissionKeys = useMemo(() => getPermissionKeys(), [])
    const canManage = permissionKeys.includes(MarketingPermission.MANAGE)
    const form = useForm<PromotionFormValues>({
        resolver: zodResolver(promotionFormSchema),
        defaultValues: DEFAULT_FORM,
    })
    const listQuery = useQuery({
        queryKey: ['marketing', 'promotion', 'list'],
        queryFn: () => promotionService.listPromotions(),
    })
    const saveMutation = useMutation({
        mutationFn: (values: PromotionFormValues) =>
            promotionService.upsertPromotion({
                type: values.type,
                name: values.name,
                rules: buildRules(values),
                startAt: values.startAt,
                endAt: values.endAt,
                priority: values.priority,
                status: values.status,
            }),
        onSuccess: () => {
            form.reset(DEFAULT_FORM)
            void queryClient.invalidateQueries({ queryKey: ['marketing', 'promotion', 'list'] })
        },
    })
    const errorMessage =
        listQuery.error instanceof Error
            ? listQuery.error.message
            : saveMutation.error instanceof Error
              ? saveMutation.error.message
              : null

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>营销活动</AppTitle>
                <AppDescription>配置满减、满折、包邮与充值赠送活动，结算时由服务端按固定顺序重算</AppDescription>
            </AppHeader>
            {errorMessage !== null && <AppMessage title={errorMessage} variant="destructive" />}
            <AppContent>
                <div className="flex flex-col gap-4">
                    {canManage && (
                        <form
                            className="grid gap-3 rounded-lg border p-4 md:grid-cols-4"
                            onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
                        >
                            <Select
                                value={form.watch('type')}
                                onValueChange={(next) => {
                                    if (next !== null) form.setValue('type', next as PromotionFormValues['type'])
                                }}
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {Object.entries(PROMOTION_TYPE_LABELS).map(([value, label]) => (
                                        <SelectItem key={value} value={value}>
                                            {label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Input placeholder="活动名称" {...form.register('name')} />
                            <Input type="number" min={0} placeholder="门槛(分)" {...form.register('minAmountCents', { valueAsNumber: true })} />
                            <Input type="number" min={0} placeholder="减免(分)" {...form.register('discountCents', { valueAsNumber: true })} />
                            <Input type="number" min={1} placeholder="件数门槛" {...form.register('minQuantity', { valueAsNumber: true })} />
                            <Input type="number" min={1} max={999} placeholder="折扣(‰)" {...form.register('discountRateMilli', { valueAsNumber: true })} />
                            <Input type="number" min={0} placeholder="赠送(分)" {...form.register('giftAmountCents', { valueAsNumber: true })} />
                            <Input placeholder="开始时间 UTC" {...form.register('startAt')} />
                            <Input placeholder="结束时间 UTC" {...form.register('endAt')} />
                            <Input type="number" placeholder="优先级" {...form.register('priority', { valueAsNumber: true })} />
                            <Button type="submit" disabled={saveMutation.isPending}>
                                {saveMutation.isPending ? '保存中...' : '保存活动'}
                            </Button>
                            {Object.values(form.formState.errors)[0]?.message !== undefined && (
                                <p className="text-xs text-destructive md:col-span-3">
                                    {Object.values(form.formState.errors)[0]?.message}
                                </p>
                            )}
                        </form>
                    )}
                    {listQuery.isLoading ? (
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-8 w-full" />
                            <Skeleton className="h-8 w-full" />
                        </div>
                    ) : (listQuery.data?.items.length ?? 0) === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">暂无营销活动</p>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>活动名称</TableHead>
                                    <TableHead>类型</TableHead>
                                    <TableHead>规则</TableHead>
                                    <TableHead>有效期</TableHead>
                                    <TableHead>优先级</TableHead>
                                    <TableHead>命中/优惠</TableHead>
                                    <TableHead>状态</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {listQuery.data?.items.map((row) => (
                                    <TableRow key={row.id}>
                                        <TableCell>{row.name}</TableCell>
                                        <TableCell>{PROMOTION_TYPE_LABELS[row.type]}</TableCell>
                                        <TableCell>{describeRules(row.type, row.rules)}</TableCell>
                                        <TableCell className="text-xs">
                                            {row.startAt.slice(0, 10)} ~ {row.endAt.slice(0, 10)}
                                        </TableCell>
                                        <TableCell>{row.priority}</TableCell>
                                        <TableCell>
                                            {row.hitCount} / ¥{formatCentsToYuan(row.discountTotalCents)}
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant={row.status === 2 ? 'default' : 'secondary'}>
                                                {PROMOTION_STATUS_LABELS[row.status]}
                                            </Badge>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </div>
            </AppContent>
        </AppPage>
    )
}
