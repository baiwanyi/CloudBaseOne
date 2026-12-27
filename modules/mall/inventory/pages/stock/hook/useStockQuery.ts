/**
 * 库存查询 Hook：封装库存分页筛选、SKU 选项读取。
 * 复用约定：数据经 inventoryService 获取，分页状态由 usePagination 管理。
 * 关键约束：筛选变化重置页码；SKU 选项供入库/盘点选择。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useDebounce, usePagination } from '@apps/hooks'
import type { InventorySkuOption, StockItem } from '../../../../../../cloudfunctions/inventory/inventory.contracts'
import { inventoryService } from '../../../services/inventory.service'

export interface UseStockQueryResult {
    items: StockItem[]
    skuOptions: InventorySkuOption[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    keyword: string
    setKeyword: (keyword: string) => void
    isLowStockOnly: boolean
    setLowStockOnly: (lowStock: boolean) => void
}

const PAGE_SIZE = 20

export const useStockQuery = (): UseStockQueryResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, PAGE_SIZE)
    const [keyword, setKeywordState] = useState('')
    const [isLowStockOnly, setLowStockState] = useState(false)
    const debouncedKeyword = useDebounce(keyword, 300).trim()
    const listQuery = useQuery({
        queryKey: ['inventory-stock', 'list', page, debouncedKeyword, isLowStockOnly],
        queryFn: () =>
            inventoryService.listStock({
                page,
                pageSize: PAGE_SIZE,
                ...(debouncedKeyword.length > 0 ? { keyword: debouncedKeyword } : {}),
                ...(isLowStockOnly ? { lowStock: true } : {}),
            }),
    })
    const skuQuery = useQuery({
        queryKey: ['inventory-stock', 'skus'],
        queryFn: () => inventoryService.listSkuOptions({}),
    })
    const firstError = listQuery.error ?? skuQuery.error
    return {
        items: listQuery.data?.items ?? [],
        skuOptions: skuQuery.data?.items ?? [],
        isLoading: listQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
        keyword,
        setKeyword: (value) => {
            setKeywordState(value)
            reset()
        },
        isLowStockOnly,
        setLowStockOnly: (value) => {
            setLowStockState(value)
            reset()
        },
    }
}
