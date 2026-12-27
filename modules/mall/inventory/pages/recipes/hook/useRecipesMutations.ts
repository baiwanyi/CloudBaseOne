/**
 * 配方写操作 Hook：封装配方保存、停用与预估可售查询。
 * 复用约定：写操作经 inventoryService 执行，成功后失效配方与库存缓存。
 * 关键约束：保存生成新版本，停用置 use_recipe=false；失败信息 toast 并回传页面。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type { RecipeUpsertInput, StockEstimateResult } from '../../../../../../cloudfunctions/inventory/inventory.contracts'
import { inventoryService } from '../../../services/inventory.service'

export interface UseRecipesMutationsResult {
    handleSave: (input: RecipeUpsertInput) => void
    handleDelete: (productSkuId: number) => void
    handleEstimate: (productSkuId: number) => void
    estimate: StockEstimateResult | null
    isSaving: boolean
    actionError: string | null
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useRecipesMutations = (): UseRecipesMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const [estimate, setEstimate] = useState<StockEstimateResult | null>(null)

    const reportError = (error: unknown, fallback: string): void => {
        const message = getErrorText(error, fallback)
        setActionError(message)
        toast.error(message)
    }

    const invalidate = (): Promise<unknown> =>
        Promise.all([
            queryClient.invalidateQueries({ queryKey: ['inventory-recipes'] }),
            queryClient.invalidateQueries({ queryKey: ['inventory-stock'] }),
        ])

    const saveMutation = useMutation({
        mutationFn: (input: RecipeUpsertInput) => inventoryService.upsertRecipe(input),
        onSuccess: async (result) => {
            setActionError(null)
            setEstimate(null)
            await invalidate()
            toast.success(`配方已保存 v${result.version}（${result.itemCount} 项）`)
        },
        onError: (error: unknown) => reportError(error, '配方保存失败'),
    })

    const deleteMutation = useMutation({
        mutationFn: (productSkuId: number) => inventoryService.deleteRecipe(productSkuId),
        onSuccess: async (result) => {
            setActionError(null)
            setEstimate(null)
            await invalidate()
            toast.success(result.cleared ? `已停用配方 v${result.disabledVersion ?? 0}` : '当前无生效配方')
        },
        onError: (error: unknown) => reportError(error, '配方停用失败'),
    })

    const estimateMutation = useMutation({
        mutationFn: (productSkuId: number) => inventoryService.estimateStock({ productSkuId }),
        onSuccess: (result) => {
            setActionError(null)
            setEstimate(result)
            toast.success(`预估可售 ${result.estimatedCapacity}`)
        },
        onError: (error: unknown) => reportError(error, '预估可售失败'),
    })

    return {
        handleSave: (input) => saveMutation.mutate(input),
        handleDelete: (productSkuId) => deleteMutation.mutate(productSkuId),
        handleEstimate: (productSkuId) => estimateMutation.mutate(productSkuId),
        estimate,
        isSaving: saveMutation.isPending || deleteMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
