/**
 * 顾客地址 Hook：按顾客 ID 查询地址并管理新增、编辑与删除。
 * 复用约定：queryKey 为 ['mall','addresses','list', customerId]，写入经 mallAdminService 地址端点。
 * 关键约束：查询前校验顾客 ID 为正整数；写操作仅在有查询归属时允许，成功后失效地址缓存。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type {
    CustomerAddressDeleteInput,
    CustomerAddressItem,
    CustomerAddressUpsertInput,
} from '../../../../../../cloudfunctions/product/mall.contracts'
import { mallAdminService } from '../../../services/mall.service'

export interface AddressFormData {
    readonly receiver: string
    readonly phone: string
    readonly region: string
    readonly detail: string
    readonly isDefault: boolean
}

export const EMPTY_ADDRESS_FORM: AddressFormData = {
    receiver: '',
    phone: '',
    region: '',
    detail: '',
    isDefault: false,
}

export interface UseMallAddressesResult {
    readonly customerIdInput: string
    readonly setCustomerIdInput: (value: string) => void
    readonly queriedCustomerId: number | null
    readonly handleQuery: () => void
    readonly addresses: readonly CustomerAddressItem[]
    readonly isLoading: boolean
    readonly error: string | null
    readonly refresh: () => void
    readonly isFormOpen: boolean
    readonly editingId: number | null
    readonly form: AddressFormData
    readonly formError: string | null
    readonly isSaving: boolean
    readonly openCreate: () => void
    readonly openEdit: (item: CustomerAddressItem) => void
    readonly closeForm: () => void
    readonly updateForm: (patch: Partial<AddressFormData>) => void
    readonly handleSave: () => Promise<boolean>
    readonly handleDelete: (item: CustomerAddressItem) => Promise<void>
}

function messageOf(error: unknown, fallback: string): string | null {
    if (error === null || error === undefined) return null
    return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

function isValidCustomerId(value: string): boolean {
    return /^[1-9]\d{0,17}$/u.test(value)
}

export function useMallAddresses(): UseMallAddressesResult {
    const queryClient = useQueryClient()
    const [customerIdInput, setCustomerIdInput] = useState('')
    const [queriedCustomerId, setQueriedCustomerId] = useState<number | null>(null)
    const [queryError, setQueryError] = useState<string | null>(null)
    const [isFormOpen, setFormOpen] = useState(false)
    const [editingId, setEditingId] = useState<number | null>(null)
    const [form, setForm] = useState<AddressFormData>(EMPTY_ADDRESS_FORM)
    const [formError, setFormError] = useState<string | null>(null)

    const listQuery = useQuery({
        queryKey: ['mall', 'addresses', 'list', queriedCustomerId],
        queryFn: () => mallAdminService.listAddresses(queriedCustomerId ?? 0),
        enabled: queriedCustomerId !== null,
    })

    const saveMutation = useMutation({
        mutationFn: (input: CustomerAddressUpsertInput) => mallAdminService.upsertAddress(input),
        onSuccess: async () => {
            toast.success('地址已保存')
            await queryClient.invalidateQueries({ queryKey: ['mall', 'addresses'] })
        },
        onError: (error) => {
            toast.error(error instanceof Error && error.message.length > 0 ? error.message : '地址保存失败')
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (input: CustomerAddressDeleteInput) => mallAdminService.deleteAddress(input),
        onSuccess: async () => {
            toast.success('地址已删除')
            await queryClient.invalidateQueries({ queryKey: ['mall', 'addresses'] })
        },
        onError: (error) => {
            toast.error(error instanceof Error && error.message.length > 0 ? error.message : '地址删除失败')
        },
    })

    const handleQuery = (): void => {
        const trimmed = customerIdInput.trim()
        if (!isValidCustomerId(trimmed)) {
            setQueryError('请输入正确的顾客 ID（正整数）')
            return
        }
        setQueryError(null)
        setFormOpen(false)
        setEditingId(null)
        setQueriedCustomerId(Number(trimmed))
    }

    const handleSave = async (): Promise<boolean> => {
        if (queriedCustomerId === null) return false
        const receiver = form.receiver.trim()
        const phone = form.phone.trim()
        const detail = form.detail.trim()
        const region = form.region.trim()
        if (receiver.length === 0 || detail.length === 0 || phone.length === 0) {
            setFormError('请填写收货人、手机号与详细地址')
            return false
        }
        setFormError(null)
        const payload: CustomerAddressUpsertInput = {
            customerId: queriedCustomerId,
            receiver,
            phone,
            detail,
            isDefault: form.isDefault,
            ...(region.length === 0 ? {} : { region }),
            ...(editingId === null ? {} : { id: editingId }),
        }
        try {
            await saveMutation.mutateAsync(payload)
            setFormOpen(false)
            setEditingId(null)
            setForm(EMPTY_ADDRESS_FORM)
            return true
        } catch {
            return false
        }
    }

    const handleDelete = async (item: CustomerAddressItem): Promise<void> => {
        if (queriedCustomerId === null) return
        try {
            await deleteMutation.mutateAsync({ customerId: queriedCustomerId, id: item.id })
        } catch {
            return
        }
    }

    return {
        customerIdInput,
        setCustomerIdInput,
        queriedCustomerId,
        handleQuery,
        addresses: listQuery.data?.items ?? [],
        isLoading: queriedCustomerId !== null && listQuery.isLoading,
        error: queryError ?? messageOf(listQuery.error, '获取地址列表失败'),
        refresh: () => {
            void queryClient.invalidateQueries({ queryKey: ['mall', 'addresses'] })
        },
        isFormOpen,
        editingId,
        form,
        formError,
        isSaving: saveMutation.isPending || deleteMutation.isPending,
        openCreate: () => {
            setEditingId(null)
            setForm(EMPTY_ADDRESS_FORM)
            setFormError(null)
            setFormOpen(true)
        },
        openEdit: (item) => {
            setEditingId(item.id)
            setForm({
                receiver: item.receiver,
                phone: item.phone,
                region: item.region,
                detail: item.detail,
                isDefault: item.isDefault,
            })
            setFormError(null)
            setFormOpen(true)
        },
        closeForm: () => {
            setFormOpen(false)
            setEditingId(null)
            setFormError(null)
        },
        updateForm: (patch) => setForm((prev) => ({ ...prev, ...patch })),
        handleSave,
        handleDelete,
    }
}
