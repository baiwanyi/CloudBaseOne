/**
 * 桌台点单页：桌台状态查看、开台、加菜、合单、清台与预约时段登记。
 * 复用约定：服务端数据经 tableService 与 TanStack Query 管理，订单七态与支付底座复用。
 * 关键约束：未结算主订单禁止清台，加菜与合单金额由服务端重算。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactElement } from 'react'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { tableService } from '../../services/table.service'

const STATUS_LABELS: Readonly<Record<0 | 1 | 2, string>> = {
    0: '空闲',
    1: '占用',
    2: '待清台',
}

export default function TablesPage(): ReactElement {
    const queryClient = useQueryClient()
    const [orderNo, setOrderNo] = useState('')
    const [orderId, setOrderId] = useState('')
    const [skuId, setSkuId] = useState('')
    const [quantity, setQuantity] = useState('1')
    const [mainOrderId, setMainOrderId] = useState('')
    const [childOrderId, setChildOrderId] = useState('')
    const [reserveAt, setReserveAt] = useState('')

    const listQuery = useQuery({ queryKey: ['tables', 'list'], queryFn: () => tableService.list() })
    const refresh = (): void => {
        void queryClient.invalidateQueries({ queryKey: ['tables', 'list'] })
    }
    const openMutation = useMutation({
        mutationFn: (tableId: number) => tableService.open({ tableId, orderNo: orderNo.trim() }),
        onSuccess: refresh,
    })
    const addMutation = useMutation({
        mutationFn: () =>
            tableService.addItems({
                orderId: Number(orderId) || 0,
                items: [{ skuId: Number(skuId) || 0, quantity: Number(quantity) || 1 }],
            }),
        onSuccess: refresh,
    })
    const mergeMutation = useMutation({
        mutationFn: () =>
            tableService.merge({ mainOrderId: Number(mainOrderId) || 0, childOrderId: Number(childOrderId) || 0 }),
        onSuccess: refresh,
    })
    const clearMutation = useMutation({ mutationFn: (tableId: number) => tableService.clear(tableId), onSuccess: refresh })
    const reserveMutation = useMutation({
        mutationFn: (tableId: number) => tableService.reserve({ tableId, reserveAt: reserveAt.trim() }),
        onSuccess: refresh,
    })
    const errorMessage = [
        openMutation.error,
        addMutation.error,
        mergeMutation.error,
        clearMutation.error,
        reserveMutation.error,
        listQuery.error,
    ].find((error) => error instanceof Error)

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>桌台与点单</AppTitle>
                <AppDescription>开台、加菜、合单、清台与预约时段；复用订单七态与支付底座</AppDescription>
            </AppHeader>
            {errorMessage !== undefined && (
                <AppMessage title={errorMessage instanceof Error ? errorMessage.message : ''} variant="destructive" />
            )}
            <AppContent>
                <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap gap-2 rounded-lg border p-3">
                        <Input className="w-44" placeholder="开台订单号" value={orderNo} onChange={(e) => setOrderNo(e.target.value)} />
                        <Input className="w-28" type="number" placeholder="加菜订单ID" value={orderId} onChange={(e) => setOrderId(e.target.value)} />
                        <Input className="w-28" type="number" placeholder="SKU ID" value={skuId} onChange={(e) => setSkuId(e.target.value)} />
                        <Input className="w-20" type="number" placeholder="数量" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
                        <Button variant="outline" disabled={addMutation.isPending} onClick={() => addMutation.mutate()}>
                            加菜
                        </Button>
                        <Input className="w-28" type="number" placeholder="主订单ID" value={mainOrderId} onChange={(e) => setMainOrderId(e.target.value)} />
                        <Input className="w-28" type="number" placeholder="子订单ID" value={childOrderId} onChange={(e) => setChildOrderId(e.target.value)} />
                        <Button variant="outline" disabled={mergeMutation.isPending} onClick={() => mergeMutation.mutate()}>
                            合单
                        </Button>
                        <Input className="w-48" placeholder="预约时间 UTC" value={reserveAt} onChange={(e) => setReserveAt(e.target.value)} />
                    </div>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>编号</TableHead>
                                <TableHead>名称</TableHead>
                                <TableHead>座位</TableHead>
                                <TableHead>状态</TableHead>
                                <TableHead>主订单</TableHead>
                                <TableHead>操作</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {(listQuery.data?.items ?? []).map((row) => (
                                <TableRow key={row.id}>
                                    <TableCell className="font-mono text-xs">{row.code}</TableCell>
                                    <TableCell>{row.name}</TableCell>
                                    <TableCell>{row.seats}</TableCell>
                                    <TableCell>
                                        <Badge variant={row.status === 1 ? 'default' : 'secondary'}>
                                            {STATUS_LABELS[row.status]}
                                        </Badge>
                                    </TableCell>
                                    <TableCell>{row.mainOrderId ?? '-'}</TableCell>
                                    <TableCell>
                                        <div className="flex flex-wrap gap-2">
                                            {row.status === 0 && (
                                                <Button
                                                    size="sm"
                                                    disabled={orderNo.trim() === '' || openMutation.isPending}
                                                    onClick={() => openMutation.mutate(row.id)}
                                                >
                                                    开台
                                                </Button>
                                            )}
                                            {row.status !== 0 && (
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    disabled={clearMutation.isPending}
                                                    onClick={() => clearMutation.mutate(row.id)}
                                                >
                                                    清台
                                                </Button>
                                            )}
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                disabled={reserveAt.trim() === '' || reserveMutation.isPending}
                                                onClick={() => reserveMutation.mutate(row.id)}
                                            >
                                                预约
                                            </Button>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            </AppContent>
        </AppPage>
    )
}
