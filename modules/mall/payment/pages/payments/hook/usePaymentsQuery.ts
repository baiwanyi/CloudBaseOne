/**
 * 支付记录查询 Hook：封装状态/渠道筛选、搜索防抖与分页。
 * 复用约定：数据经 paymentService 获取，分页状态由 usePagination 管理。
 * 关键约束：筛选变化重置页码；空列表兜底为空数组。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useDebounce, usePagination } from '@apps/hooks'
import { paymentService } from '../../../services/payment.service'

export interface UsePaymentsQueryResult {
    items: Awaited<ReturnType<typeof paymentService.listPayments>>['items']
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    keyword: string
    setKeyword: (keyword: string) => void
    statusFilter: string
    setStatusFilter: (status: string) => void
    channelFilter: string
    setChannelFilter: (channel: string) => void
}

const PAGE_SIZE = 20

export const usePaymentsQuery = (): UsePaymentsQueryResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, PAGE_SIZE)
    const [keyword, setKeywordState] = useState('')
    const [statusFilter, setStatusFilterState] = useState('all')
    const [channelFilter, setChannelFilterState] = useState('all')
    const debouncedKeyword = useDebounce(keyword, 300).trim()
    const { data, isLoading, error } = useQuery({
        queryKey: ['payment-payments', 'list', page, debouncedKeyword, statusFilter, channelFilter],
        queryFn: () =>
            paymentService.listPayments({
                page,
                pageSize: PAGE_SIZE,
                ...(debouncedKeyword.length > 0 ? { keyword: debouncedKeyword } : {}),
                ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
                ...(channelFilter !== 'all' ? { channel: channelFilter } : {}),
            }),
    })
    return {
        items: data?.items ?? [],
        isLoading,
        error: error instanceof Error ? error.message : null,
        page,
        setPage,
        totalPages: getTotalPages(data?.total ?? 0),
        keyword,
        setKeyword: (value) => {
            setKeywordState(value)
            reset()
        },
        statusFilter,
        setStatusFilter: (value) => {
            setStatusFilterState(value)
            reset()
        },
        channelFilter,
        setChannelFilter: (value) => {
            setChannelFilterState(value)
            reset()
        },
    }
}
