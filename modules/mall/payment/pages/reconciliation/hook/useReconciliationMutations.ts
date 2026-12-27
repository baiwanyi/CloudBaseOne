/**
 * 对账差异写操作 Hook：封装差异标记为已处理/已忽略。
 * 复用约定：写操作经 paymentService 执行，成功后按 payment-reconciliation 前缀失效缓存。
 * 关键约束：仅待处理项可标记；失败信息 toast 并回传页面展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { paymentService } from '../../../services/payment.service'

export interface UseReconciliationMutationsResult {
    handleResolve: (id: number, status: 'RESOLVED' | 'IGNORED') => void
    isResolving: boolean
    actionError: string | null
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useReconciliationMutations = (): UseReconciliationMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const resolveMutation = useMutation({
        mutationFn: (input: { id: number; status: 'RESOLVED' | 'IGNORED' }) =>
            paymentService.resolveReconciliation(input),
        onSuccess: async () => {
            setActionError(null)
            await queryClient.invalidateQueries({ queryKey: ['payment-reconciliation'] })
            toast.success('对账差异已标记处理')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '对账差异标记失败')
            setActionError(message)
            toast.error(message)
        },
    })

    return {
        handleResolve: (id, status) => resolveMutation.mutate({ id, status }),
        isResolving: resolveMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
