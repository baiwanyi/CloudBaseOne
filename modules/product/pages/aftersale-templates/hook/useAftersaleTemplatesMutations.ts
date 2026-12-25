/**
 * 售后模板写操作 Hook：封装模板新增/编辑、状态切换与删除。
 * 复用约定：弹窗状态由 useFormDialog 管理，成功后失效售后模板资源缓存。
 * 关键约束：提交前校验标题与正文非空；失败信息 toast 并回传页面展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { useFormDialog } from '@apps/hooks'
import type { ProductAftersaleTemplateItem } from '../../../product.contracts'
import type { AftersaleTemplateFormData } from '../AftersaleTemplates.types'
import { productService } from '../../../services/product.service'
import { INITIAL_AFTERSALE_FORM } from '../AftersaleTemplates.types'

export interface UseAftersaleTemplatesMutationsResult {
    isOpen: boolean
    editingItem: ProductAftersaleTemplateItem | null
    formData: AftersaleTemplateFormData
    updateForm: (patch: Partial<AftersaleTemplateFormData>) => void
    openCreate: () => void
    openEdit: (item: ProductAftersaleTemplateItem) => void
    close: () => void
    handleSubmit: () => void
    handleToggleStatus: (item: ProductAftersaleTemplateItem) => void
    handleDelete: (item: ProductAftersaleTemplateItem) => void
    isPending: boolean
    actionError: string | null
    clearActionError: () => void
}

const mapItemToForm = (item: ProductAftersaleTemplateItem): AftersaleTemplateFormData => ({
    title: item.title,
    content: item.content,
    sort: item.sort,
    status: item.status,
})

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useAftersaleTemplatesMutations = (): UseAftersaleTemplatesMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const dialog = useFormDialog<ProductAftersaleTemplateItem, AftersaleTemplateFormData>(
        INITIAL_AFTERSALE_FORM,
        mapItemToForm,
    )
    const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['product-aftersale-templates'] })

    const saveMutation = useMutation({
        mutationFn: (input: { id?: number; data: AftersaleTemplateFormData }) =>
            productService.upsertAftersaleTemplate({
                ...(input.id === undefined ? {} : { id: input.id }),
                title: input.data.title.trim(),
                content: input.data.content,
                sort: input.data.sort,
                status: input.data.status,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            dialog.close()
            toast.success(dialog.editingItem === null ? '售后模板创建成功' : '售后模板更新成功')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '售后模板保存失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (item: ProductAftersaleTemplateItem) => productService.deleteAftersaleTemplate(item.id),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            toast.success('售后模板已删除')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '售后模板删除失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const handleSubmit = (): void => {
        if (dialog.formData.title.trim().length === 0 || dialog.formData.content.trim().length === 0) {
            setActionError('售后模板标题与正文不能为空')
            toast.error('售后模板标题与正文不能为空')
            return
        }
        saveMutation.mutate({
            ...(dialog.editingItem === null ? {} : { id: dialog.editingItem.id }),
            data: dialog.formData,
        })
    }

    return {
        isOpen: dialog.isOpen,
        editingItem: dialog.editingItem,
        formData: dialog.formData,
        updateForm: (patch) => dialog.setFormData((previous) => ({ ...previous, ...patch })),
        openCreate: () => {
            setActionError(null)
            dialog.openCreate()
        },
        openEdit: (item) => {
            setActionError(null)
            dialog.openEdit(item)
        },
        close: () => {
            setActionError(null)
            dialog.close()
        },
        handleSubmit,
        handleToggleStatus: (item) =>
            saveMutation.mutate({
                id: item.id,
                data: { ...mapItemToForm(item), status: item.status === 1 ? 0 : 1 },
            }),
        handleDelete: (item) => deleteMutation.mutate(item),
        isPending: saveMutation.isPending || deleteMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
