/**
 * 分类写操作 Hook：封装分类新增/编辑、启停、删除与分类属性绑定的增删。
 * 复用约定：弹窗状态由 useFormDialog 与本地 state 管理，成功后按资源前缀失效缓存。
 * 关键约束：名称与属性选择必填校验在前置完成，失败信息同时 toast 与返回页面展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { useFormDialog } from '@apps/hooks'
import type { ProductCategoryAttributeItem, ProductCategoryItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { BindingFormData, CategoryFormData } from '../Categories.types'
import { productService } from '../../../services/product.service'
import { INITIAL_BINDING_FORM, INITIAL_CATEGORY_FORM } from '../Categories.types'

export interface UseCategoriesMutationsResult {
    isOpen: boolean
    editingItem: ProductCategoryItem | null
    formData: CategoryFormData
    updateForm: (patch: Partial<CategoryFormData>) => void
    openCreate: () => void
    openEdit: (item: ProductCategoryItem) => void
    close: () => void
    handleSubmit: () => void
    handleToggleStatus: (item: ProductCategoryItem) => void
    handleDelete: (item: ProductCategoryItem) => void
    bindingForm: BindingFormData
    updateBindingForm: (patch: Partial<BindingFormData>) => void
    handleAddBinding: (categoryId: number) => void
    handleRemoveBinding: (binding: ProductCategoryAttributeItem) => void
    isPending: boolean
    isDeleting: boolean
    isBindingPending: boolean
    actionError: string | null
    clearActionError: () => void
}

const mapCategoryToForm = (item: ProductCategoryItem): CategoryFormData => ({
    name: item.name,
    parentId: item.parentId,
    image: item.image ?? '',
    sort: item.sort,
    status: item.status,
})

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useCategoriesMutations = (): UseCategoriesMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const [bindingForm, setBindingForm] = useState<BindingFormData>(INITIAL_BINDING_FORM)
    const { isOpen, editingItem, formData, setFormData, openCreate, openEdit, close } = useFormDialog<
        ProductCategoryItem,
        CategoryFormData
    >(INITIAL_CATEGORY_FORM, mapCategoryToForm)

    const invalidateCategories = (): Promise<void> =>
        queryClient.invalidateQueries({ queryKey: ['product-categories'] })
    const invalidateBindings = (): Promise<void> =>
        queryClient.invalidateQueries({ queryKey: ['product-category-attributes'] })

    const saveMutation = useMutation({
        mutationFn: (input: { id?: number; data: CategoryFormData }) =>
            productService.upsertCategory({
                ...(input.id === undefined ? {} : { id: input.id }),
                parentId: input.data.parentId,
                name: input.data.name.trim(),
                image: input.data.image.trim() || null,
                sort: input.data.sort,
                status: input.data.status,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidateCategories()
            close()
            toast.success(editingItem === null ? '分类创建成功' : '分类更新成功')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '分类保存失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (item: ProductCategoryItem) => productService.deleteCategory(item.id),
        onSuccess: async () => {
            setActionError(null)
            await invalidateCategories()
            await invalidateBindings()
            toast.success('分类已删除')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '分类删除失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const addBindingMutation = useMutation({
        mutationFn: (input: { categoryId: number; form: BindingFormData }) =>
            productService.upsertCategoryAttribute({
                categoryId: input.categoryId,
                attributeId: input.form.attributeId ?? 0,
                isRequired: input.form.isRequired,
                sort: input.form.sort,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidateBindings()
            setBindingForm(INITIAL_BINDING_FORM)
            toast.success('属性绑定已添加')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '属性绑定失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const removeBindingMutation = useMutation({
        mutationFn: (binding: ProductCategoryAttributeItem) => productService.deleteCategoryAttribute(binding.id),
        onSuccess: async () => {
            setActionError(null)
            await invalidateBindings()
            toast.success('属性绑定已移除')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '移除属性绑定失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const handleOpenCreate = (): void => {
        setActionError(null)
        openCreate()
    }

    const handleOpenEdit = (item: ProductCategoryItem): void => {
        setActionError(null)
        openEdit(item)
    }

    const handleClose = (): void => {
        setActionError(null)
        close()
    }

    const handleSubmit = (): void => {
        if (formData.name.trim().length === 0) {
            setActionError('分类名称不能为空')
            toast.error('分类名称不能为空')
            return
        }
        setActionError(null)
        saveMutation.mutate({
            ...(editingItem === null ? {} : { id: editingItem.id }),
            data: formData,
        })
    }

    const handleToggleStatus = (item: ProductCategoryItem): void => {
        setActionError(null)
        saveMutation.mutate({
            id: item.id,
            data:
                mapCategoryToForm(item).status === 1
                    ? { ...mapCategoryToForm(item), status: 0 }
                    : { ...mapCategoryToForm(item), status: 1 },
        })
    }

    const handleAddBinding = (categoryId: number): void => {
        if (bindingForm.attributeId === null) {
            setActionError('请选择要绑定的属性')
            toast.error('请选择要绑定的属性')
            return
        }
        addBindingMutation.mutate({ categoryId, form: bindingForm })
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
        handleToggleStatus,
        handleDelete: (item) => deleteMutation.mutate(item),
        bindingForm,
        updateBindingForm: (patch) => setBindingForm((previous) => ({ ...previous, ...patch })),
        handleAddBinding,
        handleRemoveBinding: (binding) => removeBindingMutation.mutate(binding),
        isPending: saveMutation.isPending,
        isDeleting: deleteMutation.isPending,
        isBindingPending: addBindingMutation.isPending || removeBindingMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
