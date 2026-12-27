/**
 * SKU 模板查询 Hook：读取模板列表。
 * 复用约定：数据经 productService 获取，按资源前缀缓存。
 * 关键约束：空列表兜底为空数组，查询错误保留原始文案。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import type { ProductSkuTemplateItem } from '../../../../../../cloudfunctions/product/product.contracts'
import { productService } from '../../../services/product.service'

export interface UseSkuTemplatesQueryResult {
    items: ProductSkuTemplateItem[]
    isLoading: boolean
    error: string | null
}

export const useSkuTemplatesQuery = (): UseSkuTemplatesQueryResult => {
    const { data, isLoading, error } = useQuery({
        queryKey: ['product-sku-templates', 'list'],
        queryFn: () => productService.listSkuTemplates(),
    })
    return {
        items: data ?? [],
        isLoading,
        error: error instanceof Error ? error.message : null,
    }
}
