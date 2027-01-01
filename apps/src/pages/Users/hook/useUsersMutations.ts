/**
 * 用户管理写操作 Hook：封装资料更新、角色分配与账户删除及编辑、删除确认弹窗状态。
 * 复用约定：表单弹窗由 useFormDialog 管理，成功后按资源键失效用户与角色缓存，错误保留原始文案并通过 toast 与页面消息展示。
 * 关键约束：角色分配仅在具备 system:user 权限时开放入口；等待态由各 mutation 汇总暴露。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { useTranslation } from '@apps/hooks'
import { useFormDialog } from '@apps/hooks/useFormDialog'
import { adminUserService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { AdminUserItem, AdminUserUpdateInput } from '@packages/contracts'
import { USER_NICKNAME_MAX_LENGTH, type UserFormData } from '../Users.types'

const INITIAL_FORM: UserFormData = { nickname: '', role: 'support' }

const mapUserToForm = (item: AdminUserItem): UserFormData => ({
    nickname: item.nickname,
    role: item.role ?? 'support',
})

function getErrorText(error: unknown, fallback: string): string {
    return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

/** useUsersMutations 返回值 */
export interface UseUsersMutationsResult {
    readonly isOpen: boolean
    readonly editingItem: AdminUserItem | null
    readonly formData: UserFormData
    readonly setFormData: Dispatch<SetStateAction<UserFormData>>
    readonly deleteTarget: AdminUserItem | null
    readonly setDeleteTarget: (item: AdminUserItem | null) => void
    readonly openEdit: (item: AdminUserItem) => void
    readonly closeEdit: () => void
    readonly closeDelete: () => void
    readonly handleSubmit: () => void
    readonly handleAssignRole: (uid: string, role: string) => void
    readonly handleDelete: () => void
    readonly actionError: string | null
    readonly isPending: boolean
    readonly isDeleting: boolean
}

/** 用户资料、角色与删除编排 */
export function useUsersMutations(): UseUsersMutationsResult {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const { isOpen, editingItem, formData, setFormData, openEdit, close } = useFormDialog<AdminUserItem, UserFormData>(
        INITIAL_FORM,
        mapUserToForm,
    )
    const [deleteTarget, setDeleteTarget] = useState<AdminUserItem | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)

    const invalidateUsers = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['users', 'list'] })
        await queryClient.invalidateQueries({ queryKey: ['roles', 'list'] })
    }

    const updateMutation = useMutation({
        mutationFn: (input: AdminUserUpdateInput) => adminUserService.update(input),
        onSuccess: async () => {
            await invalidateUsers()
            setActionError(null)
            close()
            toastSuccess(t('users.toast.profileUpdated'))
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, t('users.toast.profileFailed'))
            setActionError(message)
            toastFailure(message)
        },
    })

    const roleMutation = useMutation({
        mutationFn: ({ uid, role }: { uid: string; role: string }) => adminUserService.assignRole(uid, role),
        onSuccess: async () => {
            await invalidateUsers()
            setActionError(null)
            close()
            toastSuccess(t('users.toast.roleUpdated'))
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, t('users.toast.roleFailed'))
            setActionError(message)
            toastFailure(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (uid: string) => adminUserService.remove(uid),
        onSuccess: async () => {
            await invalidateUsers()
            setActionError(null)
            setDeleteTarget(null)
            toastSuccess(t('users.toast.deleted'))
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, t('users.toast.deleteFailed'))
            setActionError(message)
            toastFailure(message)
        },
    })

    const handleOpenEdit = (item: AdminUserItem): void => {
        setActionError(null)
        openEdit(item)
    }

    const closeEdit = (): void => {
        setActionError(null)
        close()
    }

    const closeDelete = (): void => {
        setActionError(null)
        setDeleteTarget(null)
    }

    const handleSubmit = (): void => {
        const trimmedNickname = formData.nickname.trim()
        if (trimmedNickname.length === 0) {
            setActionError(t('users.error.nicknameRequired'))
            toastFailure(t('users.error.nicknameRequired'))
            return
        }
        if (trimmedNickname.length > USER_NICKNAME_MAX_LENGTH) {
            const message = t('users.error.nicknameTooLong', { max: USER_NICKNAME_MAX_LENGTH })
            setActionError(message)
            toastFailure(message)
            return
        }
        if (editingItem === null) return
        setActionError(null)
        updateMutation.mutate({ uid: editingItem.uid, nickname: trimmedNickname })
    }

    const handleAssignRole = (uid: string, role: string): void => {
        setActionError(null)
        roleMutation.mutate({ uid, role })
    }

    const handleDelete = (): void => {
        if (deleteTarget === null) return
        setActionError(null)
        deleteMutation.mutate(deleteTarget.uid)
    }

    return {
        isOpen,
        editingItem,
        formData,
        setFormData,
        deleteTarget,
        setDeleteTarget,
        openEdit: handleOpenEdit,
        closeEdit,
        closeDelete,
        handleSubmit,
        handleAssignRole,
        handleDelete,
        actionError,
        isPending: updateMutation.isPending || roleMutation.isPending,
        isDeleting: deleteMutation.isPending,
    }
}
