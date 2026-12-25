/**
 * 售后模板查询 Hook：按关键词读取售后模板列表。
 * 复用约定：数据经 productService 获取，搜索经 useDebounce 防抖。
 * 关键约束：空列表兜底为空数组，查询错误保留原始文案。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useDebounce } from '@apps/hooks'
import type { ProductAftersaleTemplateItem } from '../../../product.contracts'
import { productService } from '../../../services/product.service'

export interface UseAftersaleTemplatesQueryResult {
    items: ProductAftersaleTemplateItem[]
    isLoading: boolean
    error: string | null
    keyword: string
    setKeyword: (keyword: string) => void
}

export const useAftersaleTemplatesQuery = (): UseAftersaleTemplatesQueryResult => {
    const [keyword, setKeyword] = useState('')
    const debouncedKeyword = useDebounce(keyword, 300).trim()
    const { data, isLoading, error } = useQuery({
        queryKey: ['product-aftersale-templates', 'list', debouncedKeyword],
        queryFn: () => productService.listAftersaleTemplates(debouncedKeyword),
    })
    return {
        items: data ?? [],
        isLoading,
        error: error instanceof Error ? error.message : null,
        keyword,
        setKeyword,
    }
}
