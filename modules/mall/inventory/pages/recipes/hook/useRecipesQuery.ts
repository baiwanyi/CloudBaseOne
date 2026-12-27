/**
 * 配方查询 Hook：读取成品/物料 SKU 选项与当前成品生效配方。
 * 复用约定：数据经 inventoryService 获取；配方查询仅在选中成品时启用。
 * 关键约束：SKU 选项按类型隔离，避免成品与物料混选。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import type { InventorySkuOption, RecipeDetail } from '../../../../../../cloudfunctions/inventory/inventory.contracts'
import { inventoryService } from '../../../services/inventory.service'

export interface UseRecipesQueryResult {
    productOptions: InventorySkuOption[]
    materialOptions: InventorySkuOption[]
    recipe: RecipeDetail | null
    isRecipeLoading: boolean
    error: string | null
}

export const useRecipesQuery = (productSkuId: number | null): UseRecipesQueryResult => {
    const productQuery = useQuery({
        queryKey: ['inventory-recipes', 'products'],
        queryFn: () => inventoryService.listSkuOptions({ itemType: 'PRODUCT' }),
    })
    const materialQuery = useQuery({
        queryKey: ['inventory-recipes', 'materials'],
        queryFn: () => inventoryService.listSkuOptions({ itemType: 'MATERIAL' }),
    })
    const recipeQuery = useQuery({
        queryKey: ['inventory-recipes', 'detail', productSkuId],
        queryFn: () => inventoryService.getRecipe(productSkuId ?? 0),
        enabled: productSkuId !== null,
    })
    const firstError = productQuery.error ?? materialQuery.error ?? recipeQuery.error
    return {
        productOptions: productQuery.data?.items ?? [],
        materialOptions: materialQuery.data?.items ?? [],
        recipe: recipeQuery.data ?? null,
        isRecipeLoading: productSkuId !== null && recipeQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
    }
}
