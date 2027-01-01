/**
 * 数据快照写操作 Hook：封装创建、删除、表单弹窗与删除确认状态。
 * 复用约定：表单弹窗由 useFormDialog 管理，成功后先按资源键失效缓存再提示成功与归位，错误保留原始文案。
 * 关键约束：创建前校验名称与描述长度；删除失败时保留弹窗与错误；等待态由各 mutation 汇总暴露。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { useTranslation } from '@apps/hooks'
import { useFormDialog } from '@apps/hooks/useFormDialog'
import { snapshotService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { DataSnapshotDto, SnapshotCreateInput } from '@packages/contracts'
import { SNAPSHOT_DESCRIPTION_MAX_LENGTH, SNAPSHOT_NAME_MAX_LENGTH, type SnapshotFormData } from '../Snapshots.types'

const INITIAL_FORM: SnapshotFormData = { name: '', description: '' }

const mapSnapshotToForm = (item: DataSnapshotDto): SnapshotFormData => ({
    name: item.name,
    description: item.description ?? '',
})

function getErrorText(error: unknown, fallback: string): string {
    return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

/** useSnapshotsMutations 返回值 */
export interface UseSnapshotsMutationsResult {
    readonly isOpen: boolean
    readonly formData: SnapshotFormData
    readonly setFormData: Dispatch<SetStateAction<SnapshotFormData>>
    readonly createError: string | null
    readonly openCreate: () => void
    readonly closeCreate: () => void
    readonly handleSubmit: () => void
    readonly deleteTarget: DataSnapshotDto | null
    readonly setDeleteTarget: (item: DataSnapshotDto | null) => void
    readonly deleteError: string | null
    readonly handleConfirmDelete: () => void
    readonly closeDelete: () => void
    readonly isPending: boolean
    readonly isDeleting: boolean
}

/** 快照创建与删除编排 */
export function useSnapshotsMutations(): UseSnapshotsMutationsResult {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const { isOpen, formData, setFormData, openCreate, close } = useFormDialog<DataSnapshotDto, SnapshotFormData>(
        INITIAL_FORM,
        mapSnapshotToForm,
    )
    const [formError, setFormError] = useState<string | null>(null)
    const [deleteTarget, setDeleteTarget] = useState<DataSnapshotDto | null>(null)

    const invalidateSnapshots = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['snapshots'] })
    }

    const createMutation = useMutation({
        mutationFn: (input: SnapshotCreateInput) => snapshotService.create(input),
        onSuccess: async () => {
            await invalidateSnapshots()
            setFormError(null)
            close()
            toastSuccess(t('snapshots.toast.created'))
        },
        onError: (error: unknown) => toastFailure(getErrorText(error, t('snapshots.toast.createFailed'))),
    })

    const deleteMutation = useMutation({
        mutationFn: (id: number) => snapshotService.remove(id),
        onSuccess: async () => {
            await invalidateSnapshots()
            setDeleteTarget(null)
            toastSuccess(t('snapshots.toast.deleted'))
        },
        onError: (error: unknown) => toastFailure(getErrorText(error, t('snapshots.toast.deleteFailed'))),
    })

    const closeCreate = (): void => {
        setFormError(null)
        createMutation.reset()
        close()
    }

    const handleSubmit = (): void => {
        const trimmedName = formData.name.trim()
        const trimmedDescription = formData.description.trim()
        if (trimmedName.length === 0) {
            setFormError(t('snapshots.error.nameRequired'))
            return
        }
        if (trimmedName.length > SNAPSHOT_NAME_MAX_LENGTH) {
            setFormError(t('snapshots.error.nameTooLong', { max: SNAPSHOT_NAME_MAX_LENGTH }))
            return
        }
        if (trimmedDescription.length > SNAPSHOT_DESCRIPTION_MAX_LENGTH) {
            setFormError(t('snapshots.error.descriptionTooLong', { max: SNAPSHOT_DESCRIPTION_MAX_LENGTH }))
            return
        }
        setFormError(null)
        createMutation.mutate({
            name: trimmedName,
            ...(trimmedDescription.length === 0 ? {} : { description: trimmedDescription }),
        })
    }

    const handleConfirmDelete = (): void => {
        if (deleteTarget !== null) deleteMutation.mutate(deleteTarget.id)
    }

    const closeDelete = (): void => {
        deleteMutation.reset()
        setDeleteTarget(null)
    }

    return {
        isOpen,
        formData,
        setFormData,
        createError:
            formError ??
            (createMutation.error === null
                ? null
                : getErrorText(createMutation.error, t('snapshots.toast.createFailed'))),
        openCreate,
        closeCreate,
        handleSubmit,
        deleteTarget,
        setDeleteTarget,
        deleteError:
            deleteMutation.error === null
                ? null
                : getErrorText(deleteMutation.error, t('snapshots.toast.deleteFailed')),
        handleConfirmDelete,
        closeDelete,
        isPending: createMutation.isPending,
        isDeleting: deleteMutation.isPending,
    }
}
