/**
 * 库存查询 Hook：按 SKU ID 或商品编码查询库存详情与对应流水列表。
 * 复用约定：数据经 productService 获取，分页状态由 usePagination 管理。
 * 关键约束：未提交查询时不发请求；查询失败保留原始错误信息供页面展示。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { usePagination } from '@apps/hooks'
import type { ProductStockLookupResult, ProductStockLogItem } from '../../../product.contracts'
import type { StockLookupInput } from '../Stock.types'
import { productService } from '../../../services/product.service'

export interface UseStockQueryResult {
    lookupResult: ProductStockLookupResult | null
    logs: ProductStockLogItem[]
    isLoading: boolean
    isLogsLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
}

const PAGE_SIZE = 20

export const useStockQuery = (lookup: StockLookupInput | null): UseStockQueryResult => {
    const { page, setPage, getTotalPages } = usePagination(1, PAGE_SIZE)
    const lookupQuery = useQuery({
        queryKey: ['product-stock', 'lookup', lookup?.skuId ?? null, lookup?.code ?? ''],
        queryFn: () => productService.lookupStock(lookup ?? {}),
        enabled: lookup !== null,
        retry: false,
    })
    const lookupResult = lookupQuery.data ?? null
    const skuId = lookupResult?.skuStock.id ?? null
    const logsQuery = useQuery({
        queryKey: ['product-stock', 'logs', skuId, page],
        queryFn: () => productService.listStockLogs({ skuId, page, pageSize: PAGE_SIZE }),
        enabled: skuId !== null,
    })
    const firstError = lookupQuery.error ?? logsQuery.error

    return {
        lookupResult,
        logs: logsQuery.data?.items ?? [],
        isLoading: lookupQuery.isLoading,
        isLogsLoading: logsQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
        page,
        setPage,
        totalPages: getTotalPages(logsQuery.data?.total ?? 0),
    }
}
