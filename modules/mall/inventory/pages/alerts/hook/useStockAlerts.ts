/**
 * 补货提醒 Hook：按状态分页读取库存预警列表。
 * 复用约定：数据经 inventoryService 获取，分页状态由 usePagination 管理。
 * 关键约束：预警由库存扣减/盘点生成，入库或调整恢复后由服务端解决；页面只读。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { usePagination } from '@apps/hooks'
import type { StockAlertItem, StockAlertStatus } from '../../../../../../cloudfunctions/inventory/inventory.contracts'
import { inventoryService } from '../../../services/inventory.service'

export interface UseStockAlertsResult {
    items: StockAlertItem[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    statusFilter: StockAlertStatus | undefined
    setStatusFilter: (status: StockAlertStatus | undefined) => void
}

export const useStockAlerts = (): UseStockAlertsResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, 20)
    const [statusFilter, setStatusFilterState] = useState<StockAlertStatus | undefined>(undefined)
    const listQuery = useQuery({
        queryKey: ['inventory-stock', 'alerts', page, statusFilter ?? 'all'],
        queryFn: () =>
            inventoryService.listAlerts({
                page,
                pageSize: 20,
                ...(statusFilter === undefined ? {} : { status: statusFilter }),
            }),
    })
    return {
        items: listQuery.data?.items ?? [],
        isLoading: listQuery.isLoading,
        error: listQuery.error instanceof Error ? listQuery.error.message : null,
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
        statusFilter,
        setStatusFilter: (status) => {
            setStatusFilterState(status)
            reset()
        },
    }
}
