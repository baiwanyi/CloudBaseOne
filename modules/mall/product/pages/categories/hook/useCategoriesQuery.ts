/**
 * 分类查询 Hook：封装分类列表、属性定义与指定分类属性绑定的读取。
 * 复用约定：数据经 productService 获取，分类树与扁平选项由纯函数工具构建。
 * 关键约束：绑定查询仅在打开绑定弹窗时启用；空列表兜底为空数组。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import type {
    ProductAttributeItem,
    ProductCategoryAttributeItem,
    ProductCategoryItem,
    ProductCategoryNode,
} from '../../../../../../cloudfunctions/product/product.contracts'
import type { FlatCategoryOption, FlatCategoryRow } from '../../../utils'
import { productService } from '../../../services/product.service'
import { buildCategoryTree, flattenCategoryRows, flattenCategoryTree } from '../../../utils'

export interface UseCategoriesQueryResult {
    categories: ProductCategoryItem[]
    tree: ProductCategoryNode[]
    flatOptions: FlatCategoryOption[]
    flatRows: FlatCategoryRow[]
    attributes: ProductAttributeItem[]
    bindings: ProductCategoryAttributeItem[]
    isLoading: boolean
    isBindingsLoading: boolean
    error: string | null
}

export const useCategoriesQuery = (bindingCategoryId: number | null): UseCategoriesQueryResult => {
    const categoriesQuery = useQuery({
        queryKey: ['product-categories', 'list'],
        queryFn: () => productService.listCategories(),
    })
    const attributesQuery = useQuery({
        queryKey: ['product-attributes', 'list', 'all'],
        queryFn: () => productService.listAttributes(),
    })
    const bindingsQuery = useQuery({
        queryKey: ['product-category-attributes', 'list', bindingCategoryId],
        queryFn: () => productService.listCategoryAttributes(bindingCategoryId ?? 0),
        enabled: bindingCategoryId !== null,
    })

    const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data])
    const tree = useMemo(() => buildCategoryTree(categories), [categories])
    const flatOptions = useMemo(() => flattenCategoryTree(tree), [tree])
    const flatRows = useMemo(() => flattenCategoryRows(tree), [tree])
    const attributes = useMemo(() => attributesQuery.data ?? [], [attributesQuery.data])

    const firstError = categoriesQuery.error ?? attributesQuery.error ?? bindingsQuery.error
    return {
        categories,
        tree,
        flatOptions,
        flatRows,
        attributes,
        bindings: useMemo(() => bindingsQuery.data ?? [], [bindingsQuery.data]),
        isLoading: categoriesQuery.isLoading,
        isBindingsLoading: bindingsQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
    }
}
