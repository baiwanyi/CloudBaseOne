/**
 * 支付记录写操作 Hook：封装统一下单、网关查询与超时关单。
 * 复用约定：写操作经 paymentService 执行，成功后按 payment 前缀失效缓存。
 * 关键约束：统一下单仅传订单 ID 与渠道；失败信息 toast 并回传页面展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type { UnifiedOrderFormData } from '../Payments.types'
import { paymentService } from '../../../services/payment.service'
import { INITIAL_UNIFIED_FORM } from '../Payments.types'

export interface UsePaymentsMutationsResult {
    isUnifiedOpen: boolean
    unifiedForm: UnifiedOrderFormData
    updateUnifiedForm: (patch: Partial<UnifiedOrderFormData>) => void
    openUnified: () => void
    closeUnified: () => void
    handleUnifiedOrder: () => void
    handleQueryGateway: (outTradeNo: string) => void
    handleTimeoutClose: () => void
    isPending: boolean
    actionError: string | null
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const usePaymentsMutations = (): UsePaymentsMutationsResult => {
    const queryClient = useQueryClient()
    const [isUnifiedOpen, setIsUnifiedOpen] = useState(false)
    const [unifiedForm, setUnifiedForm] = useState<UnifiedOrderFormData>(INITIAL_UNIFIED_FORM)
    const [actionError, setActionError] = useState<string | null>(null)
    const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['payment-payments'] })

    const unifiedMutation = useMutation({
        mutationFn: (input: UnifiedOrderFormData) =>
            paymentService.unifiedOrder({
                orderId: input.orderId ?? 0,
                channel: input.channel,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            setIsUnifiedOpen(false)
            setUnifiedForm(INITIAL_UNIFIED_FORM)
            toast.success('统一下单成功')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '统一下单失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const queryMutation = useMutation({
        mutationFn: (outTradeNo: string) => paymentService.queryOrder({ outTradeNo }),
        onSuccess: (result) => {
            setActionError(null)
            toast.success(`网关状态：${String(result.gatewayStatus ?? '未知')}`)
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '支付查询失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const timeoutMutation = useMutation({
        mutationFn: () => paymentService.timeoutClose(),
        onSuccess: async (result) => {
            setActionError(null)
            await invalidate()
            toast.success(`已关闭 ${result.closed} 笔超时支付单`)
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '超时关单失败')
            setActionError(message)
            toast.error(message)
        },
    })

    return {
        isUnifiedOpen,
        unifiedForm,
        updateUnifiedForm: (patch) => setUnifiedForm((previous) => ({ ...previous, ...patch })),
        openUnified: () => {
            setActionError(null)
            setIsUnifiedOpen(true)
        },
        closeUnified: () => {
            setActionError(null)
            setIsUnifiedOpen(false)
        },
        handleUnifiedOrder: () => {
            if (unifiedForm.orderId === null) {
                setActionError('请输入订单 ID')
                toast.error('请输入订单 ID')
                return
            }
            unifiedMutation.mutate(unifiedForm)
        },
        handleQueryGateway: (outTradeNo) => queryMutation.mutate(outTradeNo),
        handleTimeoutClose: () => timeoutMutation.mutate(),
        isPending: unifiedMutation.isPending || queryMutation.isPending || timeoutMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
