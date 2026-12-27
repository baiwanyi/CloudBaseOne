/**
 * 退款写操作 Hook：封装退款申请与双人分离审批。
 * 复用约定：写操作经 paymentService 执行，成功后按 payment-refunds 前缀失效缓存。
 * 关键约束：申请人与审批人由后端校验分离；失败信息 toast 并回传页面展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { paymentService } from '../../../services/payment.service'

export interface RefundApplyFormData {
    paymentId: number | null
    amountCents: number
    reason: string
}

export const INITIAL_REFUND_FORM: RefundApplyFormData = {
    paymentId: null,
    amountCents: 0,
    reason: '',
}

export interface UseRefundsMutationsResult {
    isApplyOpen: boolean
    form: RefundApplyFormData
    updateForm: (patch: Partial<RefundApplyFormData>) => void
    openApply: () => void
    closeApply: () => void
    handleApply: () => void
    handleAudit: (id: number, approved: boolean) => void
    isPending: boolean
    actionError: string | null
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useRefundsMutations = (): UseRefundsMutationsResult => {
    const queryClient = useQueryClient()
    const [isApplyOpen, setIsApplyOpen] = useState(false)
    const [form, setForm] = useState<RefundApplyFormData>(INITIAL_REFUND_FORM)
    const [actionError, setActionError] = useState<string | null>(null)
    const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['payment-refunds'] })

    const applyMutation = useMutation({
        mutationFn: (input: RefundApplyFormData) =>
            paymentService.applyRefund({
                paymentId: input.paymentId ?? 0,
                amountCents: input.amountCents,
                reason: input.reason.trim(),
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            setIsApplyOpen(false)
            setForm(INITIAL_REFUND_FORM)
            toast.success('退款申请已提交')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '退款申请失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const auditMutation = useMutation({
        mutationFn: (input: { id: number; approved: boolean }) => paymentService.auditRefund(input),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            toast.success('退款审批已提交')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '退款审批失败')
            setActionError(message)
            toast.error(message)
        },
    })

    return {
        isApplyOpen,
        form,
        updateForm: (patch) => setForm((previous) => ({ ...previous, ...patch })),
        openApply: () => {
            setActionError(null)
            setIsApplyOpen(true)
        },
        closeApply: () => {
            setActionError(null)
            setIsApplyOpen(false)
        },
        handleApply: () => {
            if (form.paymentId === null || form.amountCents <= 0 || form.reason.trim().length === 0) {
                setActionError('请填写支付单 ID、退款金额（分）与原因')
                toast.error('请填写支付单 ID、退款金额（分）与原因')
                return
            }
            applyMutation.mutate(form)
        },
        handleAudit: (id, approved) => auditMutation.mutate({ id, approved }),
        isPending: applyMutation.isPending || auditMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
