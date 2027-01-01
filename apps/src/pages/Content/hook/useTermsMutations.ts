/**
 * 分类写操作 Hook：封装分类新建、编辑、删除与表单/确认弹窗状态。
 * 复用约定：弹窗状态由 useFormDialog 管理，每个写操作独立 useMutation，成功后按 ['content','terms'] 失效缓存。
 * 关键约束：提交前校验名称与 slug 格式；失败信息保留原文并向用户展示，不静默吞错。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { useTranslation } from '@apps/hooks'
import { useFormDialog } from '@apps/hooks/useFormDialog'
import { contentAdminService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { TermItem } from '@packages/contracts'
import { EMPTY_TERM_FORM, type TermFormData, type TermTaxonomy } from '../Content.types'

export interface UseTermsMutationsResult {
    isOpen: boolean
    editingItem: TermItem | null
    formData: TermFormData
    setFormData: Dispatch<SetStateAction<TermFormData>>
    deleteTarget: TermItem | null
    setDeleteTarget: (item: TermItem | null) => void
    openCreate: () => void
    openEdit: (item: TermItem) => void
    close: () => void
    handleSubmit: () => void
    handleDelete: () => void
    isPending: boolean
    isDeleting: boolean
    actionError: string | null
}

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const mapTermToForm = (item: TermItem): TermFormData => ({
    name: item.name,
    slug: item.slug,
    description: item.description,
    thumbnail: item.thumbnail,
})
const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useTermsMutations = (taxonomy: TermTaxonomy): UseTermsMutationsResult => {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const [deleteTarget, setDeleteTarget] = useState<TermItem | null>(null)
    const { isOpen, editingItem, formData, setFormData, openCreate, openEdit, close } = useFormDialog<
        TermItem,
        TermFormData
    >(EMPTY_TERM_FORM, mapTermToForm)

    const invalidate = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['content', 'terms'] })
    }

    const createMutation = useMutation({
        mutationFn: (data: TermFormData) => contentAdminService.termUpsert({ taxonomy, ...data }),
        onSuccess: async () => {
            await invalidate()
            close()
            setActionError(null)
            toastSuccess(t('content.toast.created'))
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, t('common.failed'))
            setActionError(message)
            toastFailure(message)
        },
    })

    const updateMutation = useMutation({
        mutationFn: (data: TermFormData) => {
            if (editingItem === null) throw new Error(t('content.error.termMissing'))
            return contentAdminService.termUpsert({ id: editingItem.id, taxonomy, ...data })
        },
        onSuccess: async () => {
            await invalidate()
            close()
            setActionError(null)
            toastSuccess(t('content.toast.updated'))
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, t('common.failed'))
            setActionError(message)
            toastFailure(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (id: number) => contentAdminService.termRemove(id),
        onSuccess: async () => {
            await invalidate()
            setDeleteTarget(null)
            setActionError(null)
            toastSuccess(t('content.toast.deleted'))
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, t('common.failed'))
            setActionError(message)
            toastFailure(message)
        },
    })

    const handleSubmit = (): void => {
        const name = formData.name.trim()
        const slug = formData.slug.trim()
        if (name === '' || !SLUG_REGEX.test(slug)) {
            const message = t('content.error.nameAndSlugRequired')
            setActionError(message)
            toastFailure(message)
            return
        }
        const payload: TermFormData = {
            name,
            slug,
            description: formData.description.trim(),
            thumbnail: formData.thumbnail,
        }
        if (editingItem === null) createMutation.mutate(payload)
        else updateMutation.mutate(payload)
    }

    const handleDelete = (): void => {
        if (deleteTarget !== null) deleteMutation.mutate(deleteTarget.id)
    }

    return {
        isOpen,
        editingItem,
        formData,
        setFormData,
        deleteTarget,
        setDeleteTarget,
        openCreate,
        openEdit,
        close,
        handleSubmit,
        handleDelete,
        isPending: createMutation.isPending || updateMutation.isPending,
        isDeleting: deleteMutation.isPending,
        actionError,
    }
}
