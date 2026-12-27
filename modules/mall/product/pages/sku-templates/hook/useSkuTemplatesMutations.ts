/**
 * SKU 模板写操作 Hook：封装模板新增/编辑弹窗与删除。
 * 复用约定：弹窗状态由 useFormDialog 管理，成功后失效模板资源缓存。
 * 关键约束：提交前校验名称与至少一条有效规格；失败信息 toast 并回传页面展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { useFormDialog } from '@apps/hooks'
import type { ProductSkuTemplateItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { SkuTemplateFormData } from '../SkuTemplates.types'
import { productService } from '../../../services/product.service'
import { parseSpecValues } from '../../../utils'
import { INITIAL_SKU_TEMPLATE_FORM } from '../SkuTemplates.types'

export interface UseSkuTemplatesMutationsResult {
    isOpen: boolean
    editingItem: ProductSkuTemplateItem | null
    formData: SkuTemplateFormData
    updateForm: (patch: Partial<SkuTemplateFormData>) => void
    openCreate: () => void
    openEdit: (item: ProductSkuTemplateItem) => void
    close: () => void
    handleSubmit: () => void
    handleDelete: (item: ProductSkuTemplateItem) => void
    isPending: boolean
    actionError: string | null
    clearActionError: () => void
}

const mapTemplateToForm = (item: ProductSkuTemplateItem): SkuTemplateFormData => ({
    name: item.name,
    sort: item.sort,
    specs:
        item.specs.length === 0
            ? []
            : item.specs.map((group) => ({ name: group.name, valuesText: group.values.join(',') })),
})

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useSkuTemplatesMutations = (): UseSkuTemplatesMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const dialog = useFormDialog<ProductSkuTemplateItem, SkuTemplateFormData>(
        INITIAL_SKU_TEMPLATE_FORM,
        mapTemplateToForm,
    )
    const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['product-sku-templates'] })

    const saveMutation = useMutation({
        mutationFn: (input: { id?: number; data: SkuTemplateFormData }) =>
            productService.upsertSkuTemplate({
                ...(input.id === undefined ? {} : { id: input.id }),
                name: input.data.name.trim(),
                sort: input.data.sort,
                specs: input.data.specs
                    .filter((group) => group.name.trim().length > 0)
                    .map((group) => ({ name: group.name.trim(), values: parseSpecValues(group.valuesText) })),
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            dialog.close()
            toast.success(dialog.editingItem === null ? '规格模板创建成功' : '规格模板更新成功')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '规格模板保存失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (item: ProductSkuTemplateItem) => productService.deleteSkuTemplate(item.id),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            toast.success('规格模板已删除')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '规格模板删除失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const handleSubmit = (): void => {
        const specs = dialog.formData.specs
            .filter((group) => group.name.trim().length > 0)
            .map((group) => ({ name: group.name.trim(), values: parseSpecValues(group.valuesText) }))
        if (dialog.formData.name.trim().length === 0) {
            setActionError('模板名称不能为空')
            toast.error('模板名称不能为空')
            return
        }
        if (specs.length === 0 || specs.some((group) => group.values.length === 0)) {
            setActionError('请填写至少一条包含规格值的规格组')
            toast.error('请填写至少一条包含规格值的规格组')
            return
        }
        const names = specs.map((group) => group.name)
        if (new Set(names).size !== names.length) {
            setActionError('规格名称不能重复')
            toast.error('规格名称不能重复')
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
        handleDelete: (item) => deleteMutation.mutate(item),
        isPending: saveMutation.isPending || deleteMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
