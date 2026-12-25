/**
 * 对账差异查询 Hook：分页读取对账差异与租户支付接入配置（掩码）。
 * 复用约定：数据经 paymentService 获取，分页状态由 usePagination 管理。
 * 关键约束：仅读取掩码配置，不接触完整卡号与支付密钥。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { usePagination } from '@apps/hooks'
import type { PaymentConfigItem } from '../../../payment.contracts'
import { paymentService } from '../../../services/payment.service'

export interface UseReconciliationQueryResult {
    items: Awaited<ReturnType<typeof paymentService.listReconciliation>>['items']
    config: PaymentConfigItem | null
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
}

const PAGE_SIZE = 20

export const useReconciliationQuery = (): UseReconciliationQueryResult => {
    const { page, setPage, getTotalPages } = usePagination(1, PAGE_SIZE)
    const listQuery = useQuery({
        queryKey: ['payment-reconciliation', 'list', page],
        queryFn: () => paymentService.listReconciliation({ page, pageSize: PAGE_SIZE }),
    })
    const configQuery = useQuery({
        queryKey: ['payment-config', 'detail'],
        queryFn: () => paymentService.getConfig(),
    })
    const firstError = listQuery.error ?? configQuery.error
    return {
        items: listQuery.data?.items ?? [],
        config: configQuery.data ?? null,
        isLoading: listQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
    }
}
