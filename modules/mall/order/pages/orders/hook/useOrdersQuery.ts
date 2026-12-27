/**
 * 订单查询 Hook：封装列表筛选分页与订单详情读取。
 * 复用约定：数据经 orderService 获取，分页状态由 usePagination 管理。
 * 关键约束：筛选变化重置页码；详情查询仅在选中订单时启用。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useDebounce, usePagination } from '@apps/hooks'
import type { OrderDetail, OrderItem } from '../../../../../../cloudfunctions/order/order.contracts'
import type { OrderStatus } from '../../../../../../cloudfunctions/order/order.types'
import type { OrderChannel } from '../Orders.types'
import { orderService } from '../../../services/order.service'

export interface UseOrdersQueryResult {
    orders: OrderItem[]
    detail: OrderDetail | null
    isLoading: boolean
    isDetailLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    keyword: string
    setKeyword: (keyword: string) => void
    statusFilter: OrderStatus | undefined
    setStatusFilter: (status: OrderStatus | undefined) => void
    channelFilter: OrderChannel | undefined
    setChannelFilter: (channel: OrderChannel | undefined) => void
    agentFilter: number | null
    setAgentFilter: (agentId: number | null) => void
    sceneFilter: number | null
    setSceneFilter: (sceneId: number | null) => void
    selectedOrderId: number | null
    setSelectedOrderId: (orderId: number | null) => void
}

const PAGE_SIZE = 20

export const useOrdersQuery = (): UseOrdersQueryResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, PAGE_SIZE)
    const [keyword, setKeywordState] = useState('')
    const [statusFilter, setStatusFilterState] = useState<OrderStatus | undefined>(undefined)
    const [channelFilter, setChannelFilterState] = useState<OrderChannel | undefined>(undefined)
    const [agentFilter, setAgentFilterState] = useState<number | null>(null)
    const [sceneFilter, setSceneFilterState] = useState<number | null>(null)
    const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null)
    const debouncedKeyword = useDebounce(keyword, 300).trim()

    const listQuery = useQuery({
        queryKey: [
            'product-orders',
            'list',
            page,
            debouncedKeyword,
            statusFilter ?? 'all',
            channelFilter ?? 'all',
            agentFilter,
            sceneFilter,
        ],
        queryFn: () =>
            orderService.listOrders({
                page,
                pageSize: PAGE_SIZE,
                ...(debouncedKeyword.length > 0 ? { keyword: debouncedKeyword } : {}),
                ...(statusFilter !== undefined ? { status: statusFilter } : {}),
                ...(channelFilter !== undefined ? { channel: channelFilter } : {}),
                ...(agentFilter !== null ? { agentId: agentFilter } : {}),
                ...(sceneFilter !== null ? { sceneId: sceneFilter } : {}),
            }),
    })
    const detailQuery = useQuery({
        queryKey: ['product-orders', 'detail', selectedOrderId],
        queryFn: () => orderService.getOrder(selectedOrderId ?? 0),
        enabled: selectedOrderId !== null,
    })
    const resetPage = (): void => reset()
    const firstError = listQuery.error ?? detailQuery.error

    return {
        orders: listQuery.data?.items ?? [],
        detail: detailQuery.data ?? null,
        isLoading: listQuery.isLoading,
        isDetailLoading: selectedOrderId !== null && detailQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
        keyword,
        setKeyword: (value) => {
            setKeywordState(value)
            resetPage()
        },
        statusFilter,
        setStatusFilter: (value) => {
            setStatusFilterState(value)
            resetPage()
        },
        channelFilter,
        setChannelFilter: (value) => {
            setChannelFilterState(value)
            resetPage()
        },
        agentFilter,
        setAgentFilter: (value) => {
            setAgentFilterState(value)
            resetPage()
        },
        sceneFilter,
        setSceneFilter: (value) => {
            setSceneFilterState(value)
            resetPage()
        },
        selectedOrderId,
        setSelectedOrderId,
    }
}
