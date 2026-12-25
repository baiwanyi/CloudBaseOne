/**
 * 订单写操作 Hook：封装新建订单（校验 SKU 并联动扣库存）与状态流转（联动库存回滚与佣金作废）。
 * 复用约定：数据经 orderService 写入，成功后失效订单、库存与商品缓存。
 * 关键约束：新建订单先经 lookupStock 获取 spuId；失败信息 toast 并回传页面展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type { OrderStatus } from '../../../order.contracts'
import type { OrderFormData } from '../Orders.types'
import { orderService } from '../../../services/order.service'
import { INITIAL_ORDER_FORM } from '../Orders.types'

export interface UseOrdersMutationsResult {
    isCreateOpen: boolean
    orderForm: OrderFormData
    updateOrderForm: (patch: Partial<OrderFormData>) => void
    openCreate: () => void
    closeCreate: () => void
    handleCreate: () => void
    handleTransition: (id: number, status: OrderStatus) => void
    isCreating: boolean
    isTransitioning: boolean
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
            const stock = await orderService.lookupStock({ skuId: form.skuId })
            const spuId = stock.matchedSku?.spuId
            if (spuId === undefined) throw new Error('SKU 不存在')
            const orderNo = `O${String(Date.now())}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`
            return orderService.createOrder({
                orderNo,
                items: [{ spuId, skuId: form.skuId, quantity: form.quantity }],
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
        isCreating: createMutation.isPending,
        isTransitioning: transitionMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
