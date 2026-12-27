/**
 * 场景商品定价写操作 Hook：封装场景商品新增/编辑与删除。
 * 复用约定：弹窗状态由 useFormDialog 管理，成功后失效 scene-products 资源缓存。
 * 关键约束：提交前校验场景与商品必填；失败信息 toast 并回传页面展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { useFormDialog } from '@apps/hooks'
import { formatCentsToYuan, parseYuanToCents } from '@packages/fn/amount'
import type { SceneProductItem } from '../../../../../../cloudfunctions/scene/scene.contracts'
import type { SceneProductFormData } from '../SceneProducts.types'
import { sceneService } from '../../../services/scene.service'
import { INITIAL_SCENE_PRODUCT_FORM } from '../SceneProducts.types'

export interface UseSceneProductsMutationsResult {
    isOpen: boolean
    editingItem: SceneProductItem | null
    formData: SceneProductFormData
    updateForm: (patch: Partial<SceneProductFormData>) => void
    openCreate: () => void
    openEdit: (item: SceneProductItem) => void
    close: () => void
    handleSubmit: () => void
    handleDelete: (item: SceneProductItem) => void
    isPending: boolean
    actionError: string | null
    clearActionError: () => void
}

const mapItemToForm = (item: SceneProductItem): SceneProductFormData => ({
    sceneId: item.sceneId,
    spuId: item.spuId,
    price: formatCentsToYuan(item.priceCents),
    isRecommend: item.isRecommend,
    recommendSort: item.recommendSort,
    stock: item.stock,
})

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useSceneProductsMutations = (): UseSceneProductsMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const dialog = useFormDialog<SceneProductItem, SceneProductFormData>(INITIAL_SCENE_PRODUCT_FORM, mapItemToForm)
    const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['scene-products'] })

    const saveMutation = useMutation({
        mutationFn: (input: { id?: number; data: SceneProductFormData }) =>
            sceneService.upsertSceneProduct({
                ...(input.id === undefined ? {} : { id: input.id }),
                sceneId: input.data.sceneId ?? 0,
                spuId: input.data.spuId ?? 0,
                priceCents: parseYuanToCents(input.data.price),
                isRecommend: input.data.isRecommend,
                recommendSort: input.data.recommendSort,
                stock: input.data.stock,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            dialog.close()
            toast.success(dialog.editingItem === null ? '场景商品已创建' : '场景商品已更新')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '场景商品保存失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (item: SceneProductItem) => sceneService.deleteSceneProduct(item.id),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            toast.success('场景商品已移除')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '场景商品删除失败')
            setActionError(message)
            toast.error(message)
        },
    })

    const handleSubmit = (): void => {
        if (dialog.formData.sceneId === null || dialog.formData.spuId === null) {
            setActionError('请选择场景与商品')
            toast.error('请选择场景与商品')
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
