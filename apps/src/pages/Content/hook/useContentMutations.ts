/**
 * 内容写操作 Hook：封装保存、发布/下线、删除与表单/确认弹窗状态。
 * 复用约定：弹窗状态由 useFormDialog 管理，每个写操作独立 useMutation，成功后按资源键 ['content'] 失效缓存。
 * 关键约束：提交前校验标题与标识；失败信息保留原文并以 toast 与页面错误展示，不静默吞错。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type Dispatch, type SetStateAction, type SubmitEvent } from 'react'
import { toast } from 'sonner'
import { useFormDialog } from '@apps/hooks/useFormDialog'
import { contentAdminService } from '@apps/services'
import type { AdminPostDetail, AdminPostItem, ContentUpsertInput, PostType } from '@packages/contracts'
import { EMPTY_CONTENT_FORM, type ContentFormData } from '../Content.types'

export interface UseContentMutationsResult {
    isOpen: boolean
    editingItem: AdminPostDetail | null
    formData: ContentFormData
    setFormData: Dispatch<SetStateAction<ContentFormData>>
    deleteTarget: AdminPostItem | null
    setDeleteTarget: (item: AdminPostItem | null) => void
    openCreate: (postType: PostType) => void
    openEdit: (detail: AdminPostDetail, postType: PostType) => void
    close: () => void
    handleSubmit: (event: SubmitEvent<HTMLFormElement>) => void
    handlePublish: (item: AdminPostItem) => void
    handleDelete: () => void
    isPending: boolean
    isDeleting: boolean
    actionError: string | null
    setActionError: (message: string | null) => void
}

const mapDetailToForm = (item: AdminPostDetail): ContentFormData => ({
    id: item.id,
    postType: 'post',
    slug: item.slug,
    title: item.title,
    content: item.content,
    excerpt: item.excerpt,
})
const getErrorText = (error: unknown): string => error instanceof Error ? error.message : '操作失败'

export const useContentMutations = (): UseContentMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const [deleteTarget, setDeleteTarget] = useState<AdminPostItem | null>(null)
    const dialog = useFormDialog<AdminPostDetail, ContentFormData>(EMPTY_CONTENT_FORM, mapDetailToForm)

    const invalidate = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['content'] })
    }

    const upsertMutation = useMutation({
        mutationFn: (input: ContentUpsertInput) => contentAdminService.upsert(input),
        onSuccess: async () => {
            await invalidate()
            dialog.close()
            setActionError(null)
            toast.success('保存成功')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error)
            setActionError(message)
            toast.error(message)
        },
    })

    const publishMutation = useMutation({
        mutationFn: (input: { id: number; status: 'draft' | 'published' }) => contentAdminService.publish(input.id, input.status),
        onSuccess: async () => {
            await invalidate()
            setActionError(null)
            toast.success('状态已更新')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error)
            setActionError(message)
            toast.error(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (id: number) => contentAdminService.remove(id),
        onSuccess: async () => {
            await invalidate()
            setDeleteTarget(null)
            setActionError(null)
            toast.success('已删除')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error)
            setActionError(message)
            toast.error(message)
        },
    })

    const openCreate = (postType: PostType): void => {
        setActionError(null)
        dialog.openCreate()
        dialog.setFormData((prev) => ({ ...prev, postType }))
    }

    const openEdit = (detail: AdminPostDetail, postType: PostType): void => {
        setActionError(null)
        dialog.openEdit(detail, { ...mapDetailToForm(detail), postType })
    }

    const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        const { id, postType, slug, title, content, excerpt } = dialog.formData
        if (title.trim() === '' || slug.trim() === '') {
            const message = '请填写标题与标识'
            setActionError(message)
            toast.error(message)
            return
        }
        const input: ContentUpsertInput = {
            ...(id === null ? {} : { id }),
            postType,
            slug: slug.trim(),
            title: title.trim(),
            content,
            excerpt,
            status: 'draft',
            visibility: 'public',
        }
        upsertMutation.mutate(input)
    }

    const handlePublish = (item: AdminPostItem): void => {
        setActionError(null)
        publishMutation.mutate({ id: item.id, status: item.status === 'published' ? 'draft' : 'published' })
    }

    const handleDelete = (): void => {
        if (deleteTarget !== null) deleteMutation.mutate(deleteTarget.id)
    }

    return {
        isOpen: dialog.isOpen,
        editingItem: dialog.editingItem,
        formData: dialog.formData,
        setFormData: dialog.setFormData,
        deleteTarget,
        setDeleteTarget,
        openCreate,
        openEdit,
        close: dialog.close,
        handleSubmit,
        handlePublish,
        handleDelete,
        isPending: upsertMutation.isPending,
        isDeleting: deleteMutation.isPending,
        actionError,
        setActionError,
    }
}
