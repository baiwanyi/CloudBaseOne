/**
 * 库存流水查询 Hook：按类型分页读取库存变动流水。
 * 复用约定：数据经 inventoryService 获取，分页状态由 usePagination 管理。
 * 关键约束：流水由服务端写入，页面只读；类型筛选变化重置页码。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { usePagination } from '@apps/hooks'
import type { StockLogItem, StockLogType } from '../../../../../../cloudfunctions/inventory/inventory.contracts'
import { inventoryService } from '../../../services/inventory.service'

export interface UseStockLogsResult {
    items: StockLogItem[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    typeFilter: StockLogType | undefined
    setTypeFilter: (type: StockLogType | undefined) => void
}

export const useStockLogs = (): UseStockLogsResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, 20)
    const [typeFilter, setTypeFilterState] = useState<StockLogType | undefined>(undefined)
    const listQuery = useQuery({
        queryKey: ['inventory-stock', 'logs', page, typeFilter ?? 'all'],
        queryFn: () =>
            inventoryService.listLogs({
                page,
                pageSize: 20,
                ...(typeFilter === undefined ? {} : { type: typeFilter }),
            }),
    })
    return {
        items: listQuery.data?.items ?? [],
        isLoading: listQuery.isLoading,
        error: listQuery.error instanceof Error ? listQuery.error.message : null,
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
        typeFilter,
        setTypeFilter: (type) => {
            setTypeFilterState(type)
            reset()
        },
    }
}
