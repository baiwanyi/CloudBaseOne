/**
 * 商品写操作 Hook：封装商品保存、删除、上下架、克隆与校验错误上报。
 * 复用约定：写操作经 productService 执行，成功后按商品与库存资源前缀失效缓存并通知页面退出编辑。
 * 关键约束：错误信息 toast 提示并回传页面级错误展示；保存进行中状态由 mutate 状态汇总。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type { ProductItem, ProductSkuTemplateUpsertInput, ProductUpsertInput } from '../../../../../../cloudfunctions/product/product.contracts'
import { productService } from '../../../services/product.service'

export interface UseProductsMutationsParams {
    onEditorSaved: () => void
}

export interface UseProductsMutationsResult {
    isSaving: boolean
    isMutating: boolean
    actionError: string | null
    clearActionError: () => void
    reportError: (message: string) => void
    handleSave: (input: ProductUpsertInput) => void
    handleDelete: (item: ProductItem) => void
    handleToggleStatus: (item: ProductItem) => void
    handleClone: (id: number) => void
    handleSaveSkuTemplate: (input: ProductSkuTemplateUpsertInput) => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useProductsMutations = ({ onEditorSaved }: UseProductsMutationsParams): UseProductsMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)

    const invalidateProducts = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['product-products'] })

    const saveMutation = useMutation({
        mutationFn: (input: ProductUpsertInput) => productService.saveProduct(input),
        onSuccess: async () => {
            setActionError(null)
            await Promise.all([invalidateProducts(), queryClient.invalidateQueries({ queryKey: ['product-stock'] })])
            onEditorSaved()
            toast.success('商品保存成功')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '商品保存失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (item: ProductItem) => productService.deleteProduct(item.id),
        onSuccess: async () => {
            setActionError(null)
            await invalidateProducts()
            toast.success('商品已删除')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '商品删除失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const statusMutation = useMutation({
        mutationFn: (input: { id: number; status: 0 | 1 }) => productService.setProductStatus(input.id, input.status),
        onSuccess: async () => {
            setActionError(null)
            await invalidateProducts()
            toast.success('商品状态已更新')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '商品状态更新失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const cloneMutation = useMutation({
        mutationFn: (id: number) => productService.cloneProduct(id),
        onSuccess: async () => {
            setActionError(null)
            await invalidateProducts()
            toast.success('商品克隆成功')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '商品克隆失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const saveTemplateMutation = useMutation({
        mutationFn: (input: ProductSkuTemplateUpsertInput) => productService.upsertSkuTemplate(input),
        onSuccess: async () => {
            setActionError(null)
            await queryClient.invalidateQueries({ queryKey: ['product-sku-templates'] })
            toast.success('规格模板已保存')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '规格模板保存失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const reportError = (message: string): void => {
        setActionError(message)
        toast.error(message)
    }

    return {
        isSaving: saveMutation.isPending,
        isMutating: deleteMutation.isPending || statusMutation.isPending || cloneMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
        reportError,
        handleSave: (input) => {
            setActionError(null)
            saveMutation.mutate(input)
        },
        handleDelete: (item) => deleteMutation.mutate(item),
        handleToggleStatus: (item) =>
            statusMutation.mutate({
                id: item.id,
                status: item.status === 1 ? 0 : 1,
            }),
        handleClone: (id) => cloneMutation.mutate(id),
        handleSaveSkuTemplate: (input) => saveTemplateMutation.mutate(input),
    }
}
