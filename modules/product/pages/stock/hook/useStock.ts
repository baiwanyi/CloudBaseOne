/**
 * 库存页面组合器：协调搜索输入解析、查询入参与写入 Hook。
 * 复用约定：纯数字输入按 SKU ID 查询，其余按商品编码查询；搜索提交同时重置流水页码。
 * 关键约束：子 Hook 不互相导入，仅在组合器中组合返回并补充跨 Hook 协调逻辑。
 */
'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { useStockMutations } from './useStockMutations'
import { useStockQuery } from './useStockQuery'
import type { StockLookupInput } from '../Stock.types'
import type { UseStockMutationsResult } from './useStockMutations'
import type { UseStockQueryResult } from './useStockQuery'

export type UseStockResult = UseStockQueryResult &
    UseStockMutationsResult & {
        lookup: StockLookupInput | null
        searchText: string
        setSearchText: (text: string) => void
        handleSearch: (raw: string) => void
        submitSearch: () => void
    }

export const useStock = (): UseStockResult => {
    const [lookup, setLookup] = useState<StockLookupInput | null>(null)
    const [searchText, setSearchText] = useState('')
    const query = useStockQuery(lookup)
    const mutations = useStockMutations()

    const handleSearch = (raw: string): void => {
        const trimmed = raw.trim()
        if (trimmed.length === 0) {
            toast.error('请输入 SKU ID 或商品编码')
            return
        }
        query.setPage(1)
        setSearchText(trimmed)
        const numericId = Number(trimmed)
        if (/^\d+$/u.test(trimmed) && numericId > 0) setLookup({ skuId: numericId })
        else setLookup({ code: trimmed })
    }

    return {
        ...query,
        ...mutations,
        lookup,
        searchText,
        setSearchText,
        handleSearch,
        submitSearch: () => handleSearch(searchText),
    }
}
