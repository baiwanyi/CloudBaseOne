/**
 * 打印记录 Hook：封装面单打印记录分页查询与记录写入。
 * 复用约定：数据与写入经 logisticsService，成功后失效 logistics-prints 缓存。
 * 关键约束：打印尺寸仅允许白名单；操作人由服务端会话推导。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { useDebounce, usePagination } from '@apps/hooks'
import type { PrintRecordItem, PrintSize } from '../../../../../../cloudfunctions/logistics/logistics.contracts'
import { logisticsService } from '../../../services/logistics.service'

export const PRINT_SIZE_OPTIONS: readonly PrintSize[] = ['76x130', '100x150', 'A4']

export interface PrintFormData {
    waybillNo: string
    printSize: PrintSize
    printTemplate: string
}

export const INITIAL_PRINT_FORM: PrintFormData = { waybillNo: '', printSize: '76x130', printTemplate: '' }

export interface UsePrintRecordsResult {
    items: PrintRecordItem[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    waybillFilter: string
    setWaybillFilter: (value: string) => void
    form: PrintFormData
    updateForm: (patch: Partial<PrintFormData>) => void
    handleSave: () => void
    isSaving: boolean
    actionError: string | null
    clearActionError: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const usePrintRecords = (): UsePrintRecordsResult => {
    const queryClient = useQueryClient()
    const { page, setPage, getTotalPages, reset } = usePagination(1, 20)
    const [waybillFilter, setWaybillState] = useState('')
    const [form, setForm] = useState<PrintFormData>(INITIAL_PRINT_FORM)
    const [actionError, setActionError] = useState<string | null>(null)
    const debouncedWaybill = useDebounce(waybillFilter, 300).trim()
    const listQuery = useQuery({
        queryKey: ['logistics-prints', 'list', page, debouncedWaybill],
        queryFn: () =>
            logisticsService.listPrintRecords({
                page,
                pageSize: 20,
                ...(debouncedWaybill.length > 0 ? { waybillNo: debouncedWaybill } : {}),
            }),
    })
    const createMutation = useMutation({
        mutationFn: () =>
            logisticsService.createPrintRecord({
                waybillNo: form.waybillNo.trim(),
                printSize: form.printSize,
                printTemplate: form.printTemplate.trim(),
            }),
        onSuccess: async () => {
            setActionError(null)
            await queryClient.invalidateQueries({ queryKey: ['logistics-prints'] })
            toast.success('打印记录已写入')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, '打印记录写入失败')
            setActionError(message)
            toast.error(message)
        },
    })
    const handleSave = (): void => {
        if (form.waybillNo.trim().length === 0) {
            setActionError('请输入运单号')
            toast.error('请输入运单号')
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
        waybillFilter,
        setWaybillFilter: (value) => {
            setWaybillState(value)
            reset()
        },
        form,
        updateForm: (patch) => setForm((previous) => ({ ...previous, ...patch })),
        handleSave,
        isSaving: createMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
