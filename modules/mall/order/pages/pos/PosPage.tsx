/**
 * 收银台页：被扫/主扫模式、服务端应付试算、折扣抹零权限校验与超限二次授权。
 * 复用约定：服务端数据经 posService 与 TanStack Query 管理，金额与折扣由服务端重算。
 * 关键约束：前端不自行计算应付金额；超限返回 403 AUTHORIZATION_REQUIRED 时引导店主二次授权。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactElement } from 'react'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { formatCentsToYuan } from '@packages/fn/amount'
import type { PosCheckoutPreviewResult } from '../../../../../cloudfunctions/order/order.contracts'
import { posService } from '../../services/pos.service'

const ROLES = ['cashier', 'store_manager', 'tenant_owner', 'finance', 'support'] as const

export default function PosPage(): ReactElement {
    const queryClient = useQueryClient()
    const [scanMode, setScanMode] = useState<'SCAN' | 'PRESENT'>('SCAN')
    const [roleCode, setRoleCode] = useState<string>('cashier')
    const [skuId, setSkuId] = useState('')
    const [quantity, setQuantity] = useState('1')
    const [itemDiscountMilli, setItemDiscountMilli] = useState('0')
    const [orderDiscountMilli, setOrderDiscountMilli] = useState('0')
    const [roundCents, setRoundCents] = useState('0')
    const [orderNo, setOrderNo] = useState('')
    const [preview, setPreview] = useState<PosCheckoutPreviewResult | null>(null)

    const policiesQuery = useQuery({ queryKey: ['pos', 'policies'], queryFn: () => posService.policies() })
    const previewMutation = useMutation({
        mutationFn: () =>
            posService.preview({
                roleCode,
                scanMode,
                orderDiscountMilli: Number(orderDiscountMilli) || 0,
                roundCents: Number(roundCents) || 0,
                items: [
                    {
                        skuId: Number(skuId) || 0,
                        quantity: Number(quantity) || 1,
                        itemDiscountMilli: Number(itemDiscountMilli) || 0,
                    },
                ],
            }),
        onSuccess: (result) => setPreview(result),
    })
    const authorizationMutation = useMutation({
        mutationFn: (input: { orderNo: string; approved?: boolean }) =>
            input.approved === undefined
                ? posService.requestAuthorization({ orderNo: input.orderNo, payload: preview ?? undefined })
                : posService.decideAuthorization({
                      orderNo: input.orderNo,
                      approved: input.approved,
                      authorizerRole: 'tenant_owner',
                  }),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ['pos', 'policies'] })
        },
    })
    const requestError = previewMutation.error instanceof Error ? previewMutation.error.message : null
    const isAuthorizationRequired = requestError !== null && requestError.includes('授权')

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>收银台</AppTitle>
                <AppDescription>被扫/主扫应付试算与折扣抹零权限校验；超限需店主二次授权</AppDescription>
            </AppHeader>
            {requestError !== null && <AppMessage title={requestError} variant="destructive" />}
            <AppContent>
                <div className="flex flex-col gap-6">
                    <section className="grid gap-3 rounded-lg border p-4 md:grid-cols-4">
                        <Select
                            value={scanMode}
                            onValueChange={(next) => {
                                if (next === 'SCAN' || next === 'PRESENT') setScanMode(next)
                            }}
                        >
                            <SelectTrigger>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="SCAN">被扫</SelectItem>
                                <SelectItem value="PRESENT">主扫</SelectItem>
                            </SelectContent>
                        </Select>
                        <Select value={roleCode} onValueChange={(next) => { if (next !== null) setRoleCode(next) }}>
                            <SelectTrigger>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {ROLES.map((role) => (
                                    <SelectItem key={role} value={role}>
                                        {role}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <Input type="number" min={1} placeholder="SKU ID" value={skuId} onChange={(e) => setSkuId(e.target.value)} />
                        <Input type="number" min={1} placeholder="数量" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
                        <Input type="number" min={0} max={1000} placeholder="单品折扣(‰)" value={itemDiscountMilli} onChange={(e) => setItemDiscountMilli(e.target.value)} />
                        <Input type="number" min={0} max={1000} placeholder="整单折扣(‰)" value={orderDiscountMilli} onChange={(e) => setOrderDiscountMilli(e.target.value)} />
                        <Input type="number" min={0} max={99} placeholder="抹零(分)" value={roundCents} onChange={(e) => setRoundCents(e.target.value)} />
                        <Button disabled={previewMutation.isPending} onClick={() => previewMutation.mutate()}>
                            {previewMutation.isPending ? '试算中...' : '服务端试算'}
                        </Button>
                    </section>
                    {preview !== null && (
                        <section className="rounded-lg border p-4 text-sm">
                            <p>商品金额：¥{formatCentsToYuan(preview.goodsCents)}</p>
                            <p>单品折扣：¥{formatCentsToYuan(preview.itemDiscountCents)}</p>
                            <p>整单折扣：¥{formatCentsToYuan(preview.orderDiscountCents)}</p>
                            <p>抹零：¥{formatCentsToYuan(preview.roundCents)}</p>
                            <p className="text-base font-semibold">应付金额：¥{formatCentsToYuan(preview.payableCents)}</p>
                        </section>
                    )}
                    {isAuthorizationRequired && (
                        <section className="flex flex-col gap-2 rounded-lg border p-4">
                            <h2 className="text-sm font-semibold">超限二次授权</h2>
                            <div className="flex gap-2">
                                <Input
                                    placeholder="订单号"
                                    value={orderNo}
                                    onChange={(e) => setOrderNo(e.target.value)}
                                />
                                <Button
                                    disabled={orderNo.trim() === '' || authorizationMutation.isPending}
                                    onClick={() => authorizationMutation.mutate({ orderNo: orderNo.trim() })}
                                >
                                    申请店主授权
                                </Button>
                                <Button
                                    variant="outline"
                                    disabled={orderNo.trim() === '' || authorizationMutation.isPending}
                                    onClick={() => authorizationMutation.mutate({ orderNo: orderNo.trim(), approved: true })}
                                >
                                    店主批准
                                </Button>
                            </div>
                        </section>
                    )}
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">角色折扣权限上限</h2>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>角色</TableHead>
                                    <TableHead>单品折扣上限(‰)</TableHead>
                                    <TableHead>整单折扣上限(‰)</TableHead>
                                    <TableHead>抹零上限(分)</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {(policiesQuery.data?.items ?? []).map((row) => (
                                    <TableRow key={row.id}>
                                        <TableCell>{row.roleCode}</TableCell>
                                        <TableCell>{row.maxItemDiscountMilli}</TableCell>
                                        <TableCell>{row.maxOrderDiscountMilli}</TableCell>
                                        <TableCell>{row.maxRoundCents}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </section>
                </div>
            </AppContent>
        </AppPage>
    )
}
