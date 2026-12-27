/**
 * 退款单查询 Hook：封装分页与状态筛选。
 * 复用约定：数据经 paymentService 获取，分页状态由 usePagination 管理。
 * 关键约束：筛选变化重置页码；空列表兜底为空数组。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { usePagination } from '@apps/hooks'
import { paymentService } from '../../../services/payment.service'

export interface UseRefundsQueryResult {
    items: Awaited<ReturnType<typeof paymentService.listRefunds>>['items']
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    statusFilter: string
    setStatusFilter: (status: string) => void
}

const PAGE_SIZE = 20

export const useRefundsQuery = (): UseRefundsQueryResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, PAGE_SIZE)
    const [statusFilter, setStatusFilterState] = useState('all')
    const { data, isLoading, error } = useQuery({
        queryKey: ['payment-refunds', 'list', page, statusFilter],
        queryFn: () =>
            paymentService.listRefunds({
                page,
                pageSize: PAGE_SIZE,
                ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
            }),
    })
    return {
        items: data?.items ?? [],
        isLoading,
        error: error instanceof Error ? error.message : null,
        page,
        setPage,
        totalPages: getTotalPages(data?.total ?? 0),
        statusFilter,
        setStatusFilter: (value) => {
            setStatusFilterState(value)
            reset()
        },
    }
}
