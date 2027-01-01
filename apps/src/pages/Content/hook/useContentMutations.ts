/**
 * 内容列表写操作 Hook：封装发布/下线、删除与删除确认弹窗状态。
 * 复用约定：每个写操作独立 useMutation，成功后按资源键 ['content'] 失效缓存。
 * 关键约束：失败信息保留原文并以 toast 与页面错误展示，不静默吞错。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { contentAdminService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { AdminPostItem } from '@packages/contracts'

export interface UseContentMutationsResult {
    deleteTarget: AdminPostItem | null
    setDeleteTarget: (item: AdminPostItem | null) => void
    handlePublish: (item: AdminPostItem) => void
    handleDelete: () => void
    isDeleting: boolean
    actionError: string | null
    setActionError: (message: string | null) => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useContentMutations = (): UseContentMutationsResult => {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const [deleteTarget, setDeleteTarget] = useState<AdminPostItem | null>(null)

    const invalidate = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['content'] })
    }

    const publishMutation = useMutation({
        mutationFn: (input: { id: number; status: 'draft' | 'published' }) =>
            contentAdminService.publish(input.id, input.status),
        onSuccess: async () => {
            await invalidate()
            setActionError(null)
            toastSuccess(t('content.toast.statusUpdated'))
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, t('common.failed'))
            setActionError(message)
            toastFailure(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (id: number) => contentAdminService.remove(id),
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

    const handlePublish = (item: AdminPostItem): void => {
        setActionError(null)
        publishMutation.mutate({ id: item.id, status: item.status === 'published' ? 'draft' : 'published' })
    }

    const handleDelete = (): void => {
        if (deleteTarget !== null) deleteMutation.mutate(deleteTarget.id)
    }

    return {
        deleteTarget,
        setDeleteTarget,
        handlePublish,
        handleDelete,
        isDeleting: deleteMutation.isPending,
        actionError,
        setActionError,
    }
}
