/**
 * 品牌列表查询 Hook：封装分页、搜索防抖与列表读取。
 * 复用约定：分页状态由 usePagination 管理，数据经 productService 获取。
 * 关键约束：搜索条件变更时回到第一页；列表空值兜底为空数组。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useDebounce, usePagination } from '@apps/hooks'
import type { ProductBrandItem } from '../../../../../../cloudfunctions/product/product.contracts'
import { productService } from '../../../services/product.service'

export interface UseBrandsQueryResult {
    list: ProductBrandItem[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    keyword: string
    setKeyword: (keyword: string) => void
}

const PAGE_SIZE = 20

export const useBrandsQuery = (): UseBrandsQueryResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, PAGE_SIZE)
    const [keyword, setKeyword] = useState('')
    const debouncedKeyword = useDebounce(keyword, 300)
    const trimmedKeyword = debouncedKeyword.trim()

    const { data, isLoading, error } = useQuery({
        queryKey: ['product-brands', 'list', page, trimmedKeyword],
        queryFn: () =>
            productService.listBrands({
                page,
                pageSize: PAGE_SIZE,
                ...(trimmedKeyword.length > 0 ? { keyword: trimmedKeyword } : {}),
            }),
    })

    const handleKeywordChange = (value: string): void => {
        setKeyword(value)
        reset()
    }

    return {
        list: data?.items ?? [],
        isLoading,
        error: error instanceof Error ? error.message : null,
        page,
        setPage,
        totalPages: getTotalPages(data?.total ?? 0),
        keyword,
        setKeyword: handleKeywordChange,
    }
}
