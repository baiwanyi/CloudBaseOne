/**
 * 价格日志查询 Hook：分页查询价格变更记录并加载商品筛选选项。
 * 复用约定：数据经 productService 获取，分页状态由 usePagination 管理。
 * 关键约束：切换商品筛选时重置页码；商品 ID 为 null 时查询全部商品日志。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { usePagination } from '@apps/hooks'
import type { ProductItem, ProductPriceLogItem } from '../../../../../../cloudfunctions/product/product.contracts'
import { productService } from '../../../services/product.service'

export interface UsePriceLogsQueryResult {
    logs: ProductPriceLogItem[]
    products: ProductItem[]
    productId: number | null
    setProductId: (productId: number | null) => void
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
}

const PAGE_SIZE = 20

export const usePriceLogsQuery = (): UsePriceLogsQueryResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, PAGE_SIZE)
    const [productId, setProductIdState] = useState<number | null>(null)
    const productsQuery = useQuery({
        queryKey: ['product-products', 'list', 1, '', null, null, 'all'],
        queryFn: () => productService.listProducts({ page: 1, pageSize: 100 }),
    })
    const logsQuery = useQuery({
        queryKey: ['product-products', 'price-logs', productId, page],
        queryFn: () => productService.listProductPriceLogs(productId, page, PAGE_SIZE),
    })
    const setProductId = (next: number | null): void => {
        setProductIdState(next)
        reset()
    }
    const firstError = productsQuery.error ?? logsQuery.error
    return {
        logs: logsQuery.data?.items ?? [],
        products: productsQuery.data?.items ?? [],
        productId,
        setProductId,
        isLoading: logsQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
        page,
        setPage,
        totalPages: getTotalPages(logsQuery.data?.total ?? 0),
    }
}
