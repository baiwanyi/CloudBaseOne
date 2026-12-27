/**
 * 物流账号 Hook：封装账号列表、绑定表单与解绑操作。
 * 复用约定：数据与写入经 logisticsService，成功后失效 logistics-accounts 缓存。
 * 关键约束：凭证明文仅用于提交，不落前端存储；绑定/解绑需要 logistics:update 权限。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type { LogisticsAccountItem, LogisticsProvider } from '../../../../../../cloudfunctions/logistics/logistics.contracts'
import { logisticsService } from '../../../services/logistics.service'

export interface AccountFormData {
    provider: LogisticsProvider
    courierCode: string
    accountNo: string
    credential: string
    status: 0 | 1
}

export const INITIAL_ACCOUNT_FORM: AccountFormData = {
    provider: 'WECHAT_EXPRESS',
    courierCode: '',
    accountNo: '',
    credential: '',
    status: 1,
}

export interface UseLogisticsAccountsResult {
    items: LogisticsAccountItem[]
    isLoading: boolean
    error: string | null
    form: AccountFormData
    updateForm: (patch: Partial<AccountFormData>) => void
    handleSave: () => void
    handleUnbind: (id: number) => void
    isSaving: boolean
    actionError: string | null
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useLogisticsAccounts = (): UseLogisticsAccountsResult => {
    const queryClient = useQueryClient()
    const [form, setForm] = useState<AccountFormData>(INITIAL_ACCOUNT_FORM)
    const [actionError, setActionError] = useState<string | null>(null)
    const listQuery = useQuery({
        queryKey: ['logistics-accounts'],
        queryFn: () => logisticsService.listAccounts(),
    })
    const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['logistics-accounts'] })
    const reportError = (error: unknown, fallback: string): void => {
        const message = getErrorText(error, fallback)
        setActionError(message)
        toast.error(message)
    }
    const saveMutation = useMutation({
        mutationFn: () =>
            logisticsService.upsertAccount({
                provider: form.provider,
                courierCode: form.courierCode.trim(),
                accountNo: form.accountNo.trim(),
                credential: form.credential.trim(),
                status: form.status,
            }),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            setForm((previous) => ({ ...previous, accountNo: '', credential: '' }))
            toast.success('物流账号已保存')
        },
        onError: (error: unknown) => reportError(error, '物流账号保存失败'),
    })
    const unbindMutation = useMutation({
        mutationFn: (id: number) => logisticsService.unbindAccount(id),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            toast.success('物流账号已停用')
        },
        onError: (error: unknown) => reportError(error, '物流账号停用失败'),
    })
    const handleSave = (): void => {
        if (form.accountNo.trim().length === 0 || form.credential.trim().length === 0) {
            setActionError('请填写物流账号与凭证')
            toast.error('请填写物流账号与凭证')
            return
        }
        saveMutation.mutate()
    }
    return {
        items: listQuery.data?.items ?? [],
        isLoading: listQuery.isLoading,
        error: listQuery.error instanceof Error ? listQuery.error.message : null,
        form,
        updateForm: (patch) => setForm((previous) => ({ ...previous, ...patch })),
        handleSave,
        handleUnbind: (id) => unbindMutation.mutate(id),
        isSaving: saveMutation.isPending || unbindMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
