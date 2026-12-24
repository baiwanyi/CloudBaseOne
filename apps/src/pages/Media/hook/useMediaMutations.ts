/**
 * 媒体库写操作 Hook：封装上传、改名、删除与表单/确认弹窗状态。
 * 复用约定：改名弹窗由 useFormDialog 管理，删除确认由 useDeleteConfirm 管理，写成功后按资源键失效缓存。
 * 关键约束：提交前校验必填标题，失败信息经统一提示保留原始文案，等待态由各 mutation 汇总。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, type Dispatch, type SetStateAction } from 'react'
import { useCloudBase } from '@apps/cloudbase'
import { useDeleteConfirm } from '@apps/hooks/useDeleteConfirm'
import { useFormDialog } from '@apps/hooks/useFormDialog'
import { uploadMediaFile } from '@apps/hooks/useMediaUpload'
import { useTranslation } from '@apps/hooks/useTranslation'
import { contentAdminService } from '@apps/services'
import { toastError, toastFailure, toastSuccess } from '@packages/components/Toast'
import type { MediaItem } from '@packages/contracts'
import type { MediaRenameForm } from '../Media.types'
import { MEDIA_RESOURCE_KEY } from '../Media.types'

export interface UseMediaMutationsResult {
    isOpen: boolean
    editingItem: MediaItem | null
    formData: MediaRenameForm
    setFormData: Dispatch<SetStateAction<MediaRenameForm>>
    deleteTarget: MediaItem | null
    setDeleteTarget: (item: MediaItem | null) => void
    isDeleteOpen: boolean
    closeDelete: () => void
    openEdit: (item: MediaItem) => void
    close: () => void
    handleUpload: (file: File) => void
    handleSubmit: () => void
    handleDelete: () => void
    isPending: boolean
    isDeleting: boolean
    isUploading: boolean
}

const INITIAL_FORM: MediaRenameForm = { title: '' }
const mapItemToForm = (item: MediaItem): MediaRenameForm => ({ title: item.title })

export const useMediaMutations = (): UseMediaMutationsResult => {
    const queryClient = useQueryClient()
    const { app } = useCloudBase()
    const { t } = useTranslation()
    const { isOpen, editingItem, formData, setFormData, openEdit, close } =
        useFormDialog<MediaItem, MediaRenameForm>(INITIAL_FORM, mapItemToForm)

    const invalidateMedia = useCallback(async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: [MEDIA_RESOURCE_KEY] })
    }, [queryClient])

    const uploadMutation = useMutation({
        mutationFn: (file: File) => uploadMediaFile(file, app),
        onSuccess: async () => {
            await invalidateMedia()
            toastSuccess(t('media.uploadSuccess'))
        },
        onError: (error: unknown) => toastError(error),
    })

    const renameMutation = useMutation({
        mutationFn: ({ id, title }: { id: number; title: string }) => contentAdminService.mediaUpdate(id, title),
        onSuccess: async () => {
            await invalidateMedia()
            close()
            toastSuccess(t('media.renameSuccess'))
        },
        onError: (error: unknown) => toastError(error),
    })

    const deleteMutation = useMutation({
        mutationFn: (id: number) => contentAdminService.mediaRemove(id),
        onSuccess: async () => {
            await invalidateMedia()
            setDeleteTarget(null)
            toastSuccess(t('media.deleteSuccess'))
        },
        onError: (error: unknown) => toastError(error),
    })

    const {
        target: deleteTarget,
        setTarget: setDeleteTarget,
        handleDelete,
        open: isDeleteOpen,
        close: closeDelete,
    } = useDeleteConfirm<MediaItem>((item) => deleteMutation.mutate(item.id))

    const handleUpload = (file: File): void => {
        uploadMutation.mutate(file)
    }

    const handleSubmit = (): void => {
        const title = formData.title.trim()
        if (title.length === 0) {
            toastFailure(t('media.renameRequired'))
            return
        }
        if (editingItem !== null) {
            renameMutation.mutate({ id: editingItem.id, title })
        } else {
            close()
        }
    }

    return {
        isOpen,
        editingItem,
        formData,
        setFormData,
        deleteTarget,
        setDeleteTarget,
        isDeleteOpen,
        closeDelete,
        openEdit,
        close,
        handleUpload,
        handleSubmit,
        handleDelete,
        isPending: uploadMutation.isPending || renameMutation.isPending,
        isDeleting: deleteMutation.isPending,
        isUploading: uploadMutation.isPending,
    }
}
