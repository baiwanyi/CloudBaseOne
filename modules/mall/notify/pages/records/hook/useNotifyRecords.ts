/**
 * 通知记录 Hook：封装记录按状态/关键词分页查询与失败记录重试。
 * 复用约定：数据与写入经 notifyService，成功后失效 notify-records 缓存。
 * 关键约束：仅失败记录可重试；筛选变化重置页码，失败信息 toast 并回传页面。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { useDebounce, usePagination } from '@apps/hooks'
import type { NotificationRecordItem, NotificationStatus } from '../../../../../../cloudfunctions/service/notify.contracts'
import { notifyService } from '../../../services/notify.service'

export interface UseNotifyRecordsResult {
    items: NotificationRecordItem[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    statusFilter: NotificationStatus | undefined
    setStatusFilter: (status: NotificationStatus | undefined) => void
    keyword: string
    setKeyword: (keyword: string) => void
    handleRetry: (id: number) => void
    isRetrying: boolean
    handleDispatch: () => void
    isDispatching: boolean
    actionError: string | null
    clearActionError: () => void
}

export const useNotifyRecords = (): UseNotifyRecordsResult => {
    const queryClient = useQueryClient()
    const { page, setPage, getTotalPages, reset } = usePagination(1, 20)
    const [statusFilter, setStatusFilterState] = useState<NotificationStatus | undefined>(undefined)
    const [keyword, setKeywordState] = useState('')
    const [actionError, setActionError] = useState<string | null>(null)
    const debouncedKeyword = useDebounce(keyword, 300).trim()
    const listQuery = useQuery({
        queryKey: ['notify-records', 'list', page, statusFilter ?? 'all', debouncedKeyword],
        queryFn: () =>
            notifyService.listRecords({
                page,
                pageSize: 20,
                ...(statusFilter === undefined ? {} : { status: statusFilter }),
                ...(debouncedKeyword.length > 0 ? { keyword: debouncedKeyword } : {}),
            }),
    })
    const retryMutation = useMutation({
        mutationFn: (id: number) => notifyService.retryRecord(id),
        onSuccess: async (result) => {
            setActionError(null)
            await queryClient.invalidateQueries({ queryKey: ['notify-records'] })
            toast.success(`已重新入队，第 ${result.retryCount} 次重试`)
        },
        onError: (error: unknown) => {
            const message = error instanceof Error && error.message.length > 0 ? error.message : '记录重试失败'
            setActionError(message)
            toast.error(message)
        },
    })
    const dispatchMutation = useMutation({
        mutationFn: () => notifyService.dispatchRecords({ limit: 50 }),
        onSuccess: async (result) => {
            setActionError(null)
            await queryClient.invalidateQueries({ queryKey: ['notify-records'] })
            toast.success(`派发完成：成功 ${result.sent}，失败 ${result.failed}，跳过 ${result.skipped}`)
        },
        onError: (error: unknown) => {
            const message = error instanceof Error && error.message.length > 0 ? error.message : '通知派发失败'
            setActionError(message)
            toast.error(message)
        },
    })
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
        handleRetry: (id) => retryMutation.mutate(id),
        isRetrying: retryMutation.isPending,
        handleDispatch: () => dispatchMutation.mutate(),
        isDispatching: dispatchMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
