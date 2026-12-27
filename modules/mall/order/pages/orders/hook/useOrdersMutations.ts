/**
 * 订单写操作 Hook：封装新建订单、状态流转、发货幂等与导出 CSV 下载。
 * 复用约定：数据经 orderService 写入，成功后失效订单、库存与商品缓存；导出经服务端返回脱敏摘要并写审计。
 * 关键约束：SKU 归属由服务端解析；失败信息 toast 并回传页面展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type { OrderExportInput } from '../../../../../../cloudfunctions/order/order.contracts'
import type { OrderStatus } from '../../../../../../cloudfunctions/order/order.types'
import type { OrderFormData } from '../Orders.types'
import { orderService } from '../../../services/order.service'
import { buildOrdersCsv, INITIAL_ORDER_FORM } from '../Orders.types'

export interface UseOrdersMutationsResult {
    isCreateOpen: boolean
    orderForm: OrderFormData
    updateOrderForm: (patch: Partial<OrderFormData>) => void
    openCreate: () => void
    closeCreate: () => void
    handleCreate: () => void
    handleTransition: (id: number, status: OrderStatus) => void
    handleShip: (id: number) => void
    handleExport: (filter: OrderExportInput) => void
    isCreating: boolean
    isTransitioning: boolean
    isShipping: boolean
    isExporting: boolean
    actionError: string | null
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useOrdersMutations = (): UseOrdersMutationsResult => {
    const queryClient = useQueryClient()
    const [isCreateOpen, setIsCreateOpen] = useState(false)
    const [orderForm, setOrderForm] = useState<OrderFormData>(INITIAL_ORDER_FORM)
    const [actionError, setActionError] = useState<string | null>(null)

    const invalidateRelated = async (): Promise<void> => {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['product-orders'] }),
            queryClient.invalidateQueries({ queryKey: ['product-stock'] }),
            queryClient.invalidateQueries({ queryKey: ['product-products'] }),
        ])
    }

    const createMutation = useMutation({
        mutationFn: async (form: OrderFormData) => {
            if (form.skuId === null) throw new Error('请输入 SKU ID')
            if (form.quantity <= 0) throw new Error('购买数量必须大于 0')
            const orderNo = `O${String(Date.now())}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`
            return orderService.createOrder({
                orderNo,
                items: [{ skuId: form.skuId, quantity: form.quantity }],
                receiverName: form.receiverName.trim(),
                receiverPhone: form.receiverPhone.trim(),
                receiverAddr: form.receiverAddr.trim(),
                remark: form.remark.trim() || null,
            })
        },
        onSuccess: async () => {
            setActionError(null)
            await invalidateRelated()
            setIsCreateOpen(false)
            setOrderForm(INITIAL_ORDER_FORM)
            toast.success('订单创建成功，库存已同步扣减')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '订单创建失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const transitionMutation = useMutation({
        mutationFn: (input: { id: number; status: OrderStatus }) => orderService.transitionOrder(input),
        onSuccess: async () => {
            setActionError(null)
            await invalidateRelated()
            toast.success('订单状态已更新')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '订单状态更新失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const shipMutation = useMutation({
        mutationFn: (id: number) => orderService.shipOrder(id),
        onSuccess: async () => {
            setActionError(null)
            await queryClient.invalidateQueries({ queryKey: ['product-orders'] })
            toast.success('订单已发货')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '订单发货失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const exportMutation = useMutation({
        mutationFn: (filter: OrderExportInput) => orderService.exportOrders(filter),
        onSuccess: (result) => {
            setActionError(null)
            const blob = new Blob([`\uFEFF${buildOrdersCsv(result.items)}`], {
                type: 'text/csv;charset=utf-8',
            })
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = `orders-${result.exportedAt.replace(/[:]/gu, '-')}.csv`
            document.body.appendChild(link)
            link.click()
            link.remove()
            URL.revokeObjectURL(url)
            toast.success(`已导出 ${result.items.length} 条订单`)
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '订单导出失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const handleCreate = (): void => {
        if (
            orderForm.skuId === null ||
            orderForm.receiverName.trim().length === 0 ||
            orderForm.receiverPhone.trim().length === 0 ||
            orderForm.receiverAddr.trim().length === 0
        ) {
            setActionError('请完整填写 SKU ID 与收货信息')
            toast.error('请完整填写 SKU ID 与收货信息')
            return
        }
        createMutation.mutate(orderForm)
    }

    return {
        isCreateOpen,
        orderForm,
        updateOrderForm: (patch) => setOrderForm((previous) => ({ ...previous, ...patch })),
        openCreate: () => {
            setActionError(null)
            setOrderForm(INITIAL_ORDER_FORM)
            setIsCreateOpen(true)
        },
        closeCreate: () => {
            setActionError(null)
            setIsCreateOpen(false)
        },
        handleCreate,
        handleTransition: (id, status) => transitionMutation.mutate({ id, status }),
        handleShip: (id) => shipMutation.mutate(id),
        handleExport: (filter) => exportMutation.mutate(filter),
        isCreating: createMutation.isPending,
        isTransitioning: transitionMutation.isPending,
        isShipping: shipMutation.isPending,
        isExporting: exportMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
