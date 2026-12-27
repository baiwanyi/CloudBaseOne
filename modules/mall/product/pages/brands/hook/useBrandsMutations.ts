/**
 * 品牌写操作 Hook：封装新增/编辑弹窗、状态切换与删除操作。
 * 复用约定：弹窗状态由 useFormDialog 管理，数据经 productService 写入，成功后按资源前缀失效缓存。
 * 关键约束：提交前校验名称必填，失败信息同时 toast 与返回给页面级错误展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { useFormDialog } from '@apps/hooks'
import type { ProductBrandItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { BrandFormData } from '../Brands.types'
import { productService } from '../../../services/product.service'
import { INITIAL_BRAND_FORM } from '../Brands.types'

export interface UseBrandsMutationsResult {
    isOpen: boolean
    editingItem: ProductBrandItem | null
    formData: BrandFormData
    updateForm: (patch: Partial<BrandFormData>) => void
    openCreate: () => void
    openEdit: (item: ProductBrandItem) => void
    close: () => void
    handleSubmit: () => void
    handleToggleStatus: (item: ProductBrandItem) => void
    handleDelete: (item: ProductBrandItem) => void
    isPending: boolean
    isDeleting: boolean
    actionError: string | null
}

const mapBrandToForm = (item: ProductBrandItem): BrandFormData => ({
    name: item.name,
    image: item.image ?? '',
    description: item.description ?? '',
    sort: item.sort,
    status: item.status,
})

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useBrandsMutations = (): UseBrandsMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const { isOpen, editingItem, formData, setFormData, openCreate, openEdit, close } = useFormDialog<
        ProductBrandItem,
        BrandFormData
    >(INITIAL_BRAND_FORM, mapBrandToForm)

    const invalidateBrands = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['product-brands'] })

    const saveMutation = useMutation({
        mutationFn: (input: { id?: number; data: BrandFormData }) =>
            productService.upsertBrand({
                ...(input.id === undefined ? {} : { id: input.id }),
                name: input.data.name.trim(),
                image: input.data.image.trim() || null,
                description: input.data.description.trim() || null,
                sort: input.data.sort,
                status: input.data.status,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidateBrands()
            close()
            toast.success(editingItem === null ? '品牌创建成功' : '品牌更新成功')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '品牌保存失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const toggleMutation = useMutation({
        mutationFn: (item: ProductBrandItem) =>
            productService.upsertBrand({
                id: item.id,
                name: item.name,
                image: item.image,
                description: item.description,
                sort: item.sort,
                status: item.status === 1 ? 0 : 1,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidateBrands()
            toast.success('品牌状态已更新')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '状态更新失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (item: ProductBrandItem) => productService.deleteBrand(item.id),
        onSuccess: async () => {
            setActionError(null)
            await invalidateBrands()
            toast.success('品牌已删除')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '品牌删除失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const handleOpenCreate = (): void => {
        setActionError(null)
        openCreate()
    }

    const handleOpenEdit = (item: ProductBrandItem): void => {
        setActionError(null)
        openEdit(item)
    }

    const handleClose = (): void => {
        setActionError(null)
        close()
    }

    const handleSubmit = (): void => {
        if (formData.name.trim().length === 0) {
            setActionError('品牌名称不能为空')
            toast.error('品牌名称不能为空')
            return
        }
        setActionError(null)
        saveMutation.mutate({
            ...(editingItem === null ? {} : { id: editingItem.id }),
            data: formData,
        })
    }

    return {
        isOpen,
        editingItem,
        formData,
        updateForm: (patch) => setFormData((previous) => ({ ...previous, ...patch })),
        openCreate: handleOpenCreate,
        openEdit: handleOpenEdit,
        close: handleClose,
        handleSubmit,
        handleToggleStatus: (item) => toggleMutation.mutate(item),
        handleDelete: (item) => deleteMutation.mutate(item),
        isPending: saveMutation.isPending,
        isDeleting: deleteMutation.isPending || toggleMutation.isPending,
        actionError,
    }
}
