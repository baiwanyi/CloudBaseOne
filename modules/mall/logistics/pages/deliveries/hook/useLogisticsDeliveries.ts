/**
 * 运单 Hook：封装运单分页筛选、创建与状态流转。
 * 复用约定：数据与写入经 logisticsService，成功后失效 logistics-deliveries 缓存。
 * 关键约束：快递需运单号、即时配送需配送单号；状态流转按钮由服务端状态机校验。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { useDebounce, usePagination } from '@apps/hooks'
import type {
    DeliveryItem,
    DeliveryStatus,
    DeliveryTransitionResult,
    FulfillmentType,
    LogisticsProvider,
} from '../../../../../../cloudfunctions/logistics/logistics.contracts'
import { logisticsService } from '../../../services/logistics.service'

export interface DeliveryFormData {
    orderId: string
    provider: LogisticsProvider
    fulfillmentType: FulfillmentType
    waybillNo: string
    flashOrderNo: string
    courierCode: string
}

export const INITIAL_DELIVERY_FORM: DeliveryFormData = {
    orderId: '',
    provider: 'WECHAT_EXPRESS',
    fulfillmentType: 'EXPRESS',
    waybillNo: '',
    flashOrderNo: '',
    courierCode: '',
}

export interface UseLogisticsDeliveriesResult {
    items: DeliveryItem[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    statusFilter: DeliveryStatus | undefined
    setStatusFilter: (status: DeliveryStatus | undefined) => void
    keyword: string
    setKeyword: (keyword: string) => void
    form: DeliveryFormData
    updateForm: (patch: Partial<DeliveryFormData>) => void
    handleCreate: () => void
    handleTransition: (id: number, status: DeliveryStatus) => void
    isSaving: boolean
    actionError: string | null
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useLogisticsDeliveries = (): UseLogisticsDeliveriesResult => {
    const queryClient = useQueryClient()
    const { page, setPage, getTotalPages, reset } = usePagination(1, 20)
    const [statusFilter, setStatusFilterState] = useState<DeliveryStatus | undefined>(undefined)
    const [keyword, setKeywordState] = useState('')
    const [form, setForm] = useState<DeliveryFormData>(INITIAL_DELIVERY_FORM)
    const [actionError, setActionError] = useState<string | null>(null)
    const debouncedKeyword = useDebounce(keyword, 300).trim()
    const listQuery = useQuery({
        queryKey: ['logistics-deliveries', 'list', page, statusFilter ?? 'all', debouncedKeyword],
        queryFn: () =>
            logisticsService.listDeliveries({
                page,
                pageSize: 20,
                ...(statusFilter === undefined ? {} : { status: statusFilter }),
                ...(debouncedKeyword.length > 0 ? { keyword: debouncedKeyword } : {}),
            }),
    })
    const invalidate = (): Promise<void> =>
        queryClient.invalidateQueries({ queryKey: ['logistics-deliveries'] })
    const reportError = (error: unknown, fallback: string): void => {
        const message = getErrorText(error, fallback)
        setActionError(message)
        toast.error(message)
    }
    const createMutation = useMutation({
        mutationFn: () => {
            const orderId = Number(form.orderId)
            return logisticsService.createDelivery({
                orderId,
                provider: form.provider,
                fulfillmentType: form.fulfillmentType,
                waybillNo: form.provider === 'WECHAT_EXPRESS' ? form.waybillNo.trim() : null,
                flashOrderNo: form.provider === 'WECHAT_FLASH' ? form.flashOrderNo.trim() : null,
                courierCode: form.courierCode.trim().length > 0 ? form.courierCode.trim() : null,
            })
        },
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            toast.success('运单已创建')
        },
        onError: (error: unknown) => reportError(error, '运单创建失败'),
    })
    const transitionMutation = useMutation({
        mutationFn: (input: { id: number; status: DeliveryStatus }) =>
            logisticsService.transitionDelivery(input),
        onSuccess: async (result: DeliveryTransitionResult) => {
            setActionError(null)
            await invalidate()
            toast.success(result.isIdempotent ? '状态未变化（幂等）' : '运单状态已更新')
        },
        onError: (error: unknown) => reportError(error, '运单状态更新失败'),
    })
    const handleCreate = (): void => {
        const orderId = Number(form.orderId)
        if (!Number.isInteger(orderId) || orderId <= 0) {
            setActionError('请输入合法的订单 ID')
            toast.error('请输入合法的订单 ID')
            return
        }
        if (form.provider === 'WECHAT_EXPRESS' && form.waybillNo.trim().length === 0) {
            setActionError('快递运单号不能为空')
            toast.error('快递运单号不能为空')
            return
        }
        if (form.provider === 'WECHAT_FLASH' && form.flashOrderNo.trim().length === 0) {
            setActionError('即时配送单号不能为空')
            toast.error('即时配送单号不能为空')
            return
        }
        createMutation.mutate()
    }
    return {
        items: listQuery.data?.items ?? [],
        isLoading: listQuery.isLoading,
        error: listQuery.error instanceof Error ? listQuery.error.message : null,
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
        statusFilter,
        setStatusFilter: (status) => {
            setStatusFilterState(status)
            reset()
        },
        keyword,
        setKeyword: (value) => {
            setKeywordState(value)
            reset()
        },
        form,
        updateForm: (patch) => setForm((previous) => ({ ...previous, ...patch })),
        handleCreate,
        handleTransition: (id, status) => transitionMutation.mutate({ id, status }),
        isSaving: createMutation.isPending || transitionMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
