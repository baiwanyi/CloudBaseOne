/**
 * 商品查询 Hook：封装列表分页筛选、分类/品牌下拉、编辑详情与分类属性读取。
 * 复用约定：数据经 productService 获取，分页状态由 usePagination 管理，搜索经 useDebounce 防抖。
 * 关键约束：搜索或筛选变化重置页码；编辑分类取「表单选择覆盖值」或已加载详情的分类，避免循环依赖。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useDebounce, usePagination } from '@apps/hooks'
import type {
    ProductAftersaleTemplateItem,
    ProductAttributeItem,
    ProductCategoryAttributeItem,
    ProductCategoryItem,
    ProductDetail,
    ProductItem,
    ProductSkuTemplateItem,
} from '../../../../../../cloudfunctions/product/product.contracts'
import type { ProductBrandOption } from '../../../services/product.service'
import type { FlatCategoryOption } from '../../../utils'
import { productService } from '../../../services/product.service'
import { buildCategoryTree, flattenCategoryTree } from '../../../utils'

export interface UseProductsQueryParams {
    isEditorOpen: boolean
    editingPublicId: string | null
    /** 表单当前选择的分类覆盖值：undefined 表示沿用详情分类 */
    categoryOverride: number | null | undefined
}

export interface UseProductsQueryResult {
    list: ProductItem[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    keyword: string
    setKeyword: (keyword: string) => void
    categoryFilter: number | null
    setCategoryFilter: (categoryId: number | null) => void
    brandFilter: number | null
    setBrandFilter: (brandId: number | null) => void
    statusFilter: 0 | 1 | undefined
    setStatusFilter: (status: 0 | 1 | undefined) => void
    resetFilters: () => void
    categories: ProductCategoryItem[]
    categoryOptions: FlatCategoryOption[]
    brands: ProductBrandOption[]
    detail: ProductDetail | null
    isDetailLoading: boolean
    categoryAttributes: ProductCategoryAttributeItem[]
    attributes: ProductAttributeItem[]
    skuTemplates: ProductSkuTemplateItem[]
    aftersaleTemplates: ProductAftersaleTemplateItem[]
    initialAftersaleTemplateId: number | null
    isAftersaleLoading: boolean
}

const PAGE_SIZE = 20

export const useProductsQuery = ({
    isEditorOpen,
    editingPublicId,
    categoryOverride,
}: UseProductsQueryParams): UseProductsQueryResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, PAGE_SIZE)
    const [keyword, setKeywordState] = useState('')
    const [categoryFilter, setCategoryFilterState] = useState<number | null>(null)
    const [brandFilter, setBrandFilterState] = useState<number | null>(null)
    const [statusFilter, setStatusFilterState] = useState<0 | 1 | undefined>(undefined)
    const debouncedKeyword = useDebounce(keyword, 300)
    const trimmedKeyword = debouncedKeyword.trim()

    const listQuery = useQuery({
        queryKey: [
            'product-products',
            'list',
            page,
            trimmedKeyword,
            categoryFilter,
            brandFilter,
            statusFilter ?? 'all',
        ],
        queryFn: () =>
            productService.listProducts({
                page,
                pageSize: PAGE_SIZE,
                ...(trimmedKeyword.length > 0 ? { keyword: trimmedKeyword } : {}),
                ...(categoryFilter !== null ? { categoryId: categoryFilter } : {}),
                ...(brandFilter !== null ? { brandId: brandFilter } : {}),
                ...(statusFilter !== undefined ? { status: statusFilter } : {}),
            }),
    })
    const categoriesQuery = useQuery({
        queryKey: ['product-categories', 'list'],
        queryFn: () => productService.listCategories(),
    })
    const brandsQuery = useQuery({
        queryKey: ['product-brands', 'active'],
        queryFn: () => productService.listActiveBrands(),
    })
    const detailQuery = useQuery({
        queryKey: ['product-products', 'detail', editingPublicId],
        queryFn: () => productService.getProduct(editingPublicId ?? ''),
        enabled: editingPublicId !== null,
    })
    const detail = detailQuery.data ?? null
    const editingCategoryId = categoryOverride !== undefined ? categoryOverride : (detail?.categoryId ?? null)
    const categoryAttributesQuery = useQuery({
        queryKey: ['product-category-attributes', 'list', editingCategoryId],
        queryFn: () => productService.listCategoryAttributes(editingCategoryId ?? 0),
        enabled: isEditorOpen && editingCategoryId !== null,
    })
    const attributesQuery = useQuery({
        queryKey: ['product-attributes', 'list', 'all'],
        queryFn: () => productService.listAttributes(),
        enabled: isEditorOpen,
    })
    const skuTemplatesQuery = useQuery({
        queryKey: ['product-sku-templates', 'list'],
        queryFn: () => productService.listSkuTemplates(),
        enabled: isEditorOpen,
    })
    const aftersaleTemplatesQuery = useQuery({
        queryKey: ['product-aftersale-templates', 'list'],
        queryFn: () => productService.listAftersaleTemplates(),
        enabled: isEditorOpen,
    })
    const productAftersaleQuery = useQuery({
        queryKey: ['product-products', 'aftersale', detail?.id ?? null],
        queryFn: () => productService.getProductAftersale(detail?.id ?? 0),
        enabled: detail !== null,
    })

    const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data])
    const categoryOptions = useMemo(() => flattenCategoryTree(buildCategoryTree(categories)), [categories])
    const editorError = isEditorOpen
        ? (detailQuery.error ??
          categoryAttributesQuery.error ??
          attributesQuery.error ??
          skuTemplatesQuery.error ??
          aftersaleTemplatesQuery.error ??
          productAftersaleQuery.error)
        : null
    const firstError = listQuery.error ?? categoriesQuery.error ?? brandsQuery.error ?? editorError

    const handleKeywordChange = (value: string): void => {
        setKeywordState(value)
        reset()
    }
    const handleCategoryFilter = (categoryId: number | null): void => {
        setCategoryFilterState(categoryId)
        reset()
    }
    const handleBrandFilter = (brandId: number | null): void => {
        setBrandFilterState(brandId)
        reset()
    }
    const handleStatusFilter = (status: 0 | 1 | undefined): void => {
        setStatusFilterState(status)
        reset()
    }
    const resetFilters = (): void => {
        setKeywordState('')
        setCategoryFilterState(null)
        setBrandFilterState(null)
        setStatusFilterState(undefined)
        reset()
    }

    return {
        list: listQuery.data?.items ?? [],
        isLoading: listQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
        keyword,
        setKeyword: handleKeywordChange,
        categoryFilter,
        setCategoryFilter: handleCategoryFilter,
        brandFilter,
        setBrandFilter: handleBrandFilter,
        statusFilter,
        setStatusFilter: handleStatusFilter,
        resetFilters,
        categories,
        categoryOptions,
        brands: brandsQuery.data ?? [],
        detail,
        isDetailLoading: editingPublicId !== null && detailQuery.isLoading,
        categoryAttributes: categoryAttributesQuery.data ?? [],
        attributes: attributesQuery.data ?? [],
        skuTemplates: skuTemplatesQuery.data ?? [],
        aftersaleTemplates: aftersaleTemplatesQuery.data ?? [],
        initialAftersaleTemplateId: productAftersaleQuery.data ?? null,
        isAftersaleLoading: detail !== null && productAftersaleQuery.isLoading,
    }
}
