/**
 * 日志列表查询 Hook：按页签管理筛选、分页、列表与详情只读查询。
 * 复用约定：分页由 usePagination 管理，queryKey 遵循 [resource, ...params, 'list' | 'detail']，数据经 @apps/services 获取。
 * 关键约束：筛选变化即重置页码；列表空值兜底为空数组；详情查询仅在非登录页签且选中详情时启用。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { usePagination } from '@apps/hooks/usePagination'
import { loginLogService, systemService, type LogQueryInput } from '@apps/services'
import type { LogTabType, LoginLogDto, OperationLogDetailDto, OperationLogDto } from '@packages/contracts'
import { LOG_PAGE_SIZE } from '../Logging.types'

function toErrorMessage(err: unknown, fallback: string): string | null {
    if (err instanceof Error && err.message.length > 0) return err.message
    return err === null || err === undefined ? null : fallback
}

/** useOperationLogsQuery 返回值 */
export interface UseOperationLogsQueryResult {
    readonly tab: LogTabType
    readonly setTab: (tab: LogTabType) => void
    readonly page: number
    readonly setPage: (page: number) => void
    readonly totalPages: number
    readonly queryInput: LogQueryInput
    readonly keyword: string
    readonly setKeyword: (keyword: string) => void
    readonly ip: string
    readonly setIp: (ip: string) => void
    readonly startDate: string
    readonly setStartDate: (value: string) => void
    readonly endDate: string
    readonly setEndDate: (value: string) => void
    readonly list: readonly OperationLogDto[] | readonly LoginLogDto[]
    readonly total: number
    readonly isLoading: boolean
    readonly error: string | null
    readonly refresh: () => void
    readonly isDetailOpen: boolean
    readonly detail: OperationLogDetailDto | null
    readonly isDetailLoading: boolean
    readonly detailError: string | null
    readonly openDetail: (id: number) => void
    readonly closeDetail: () => void
}

/** 日志只读查询与筛选状态 */
export function useOperationLogsQuery(): UseOperationLogsQueryResult {
    const { t } = useTranslation()
    const [tab, setTabState] = useState<LogTabType>('operation')
    const [keyword, setKeywordState] = useState('')
    const [ip, setIpState] = useState('')
    const [startDate, setStartDateState] = useState('')
    const [endDate, setEndDateState] = useState('')
    const [detailId, setDetailId] = useState<number | null>(null)
    const { page, setPage, getTotalPages, pageSize, reset } = usePagination(1, LOG_PAGE_SIZE)

    const isLoginTab = tab === 'login'
    const logType = isLoginTab ? undefined : tab
    const queryInput: LogQueryInput = {
        ...(logType === undefined ? {} : { type: logType }),
        ...(keyword.length > 0 ? { keyword } : {}),
        ...(ip.length > 0 ? { ip } : {}),
        ...(startDate.length > 0 ? { startDate } : {}),
        ...(endDate.length > 0 ? { endDate } : {}),
        page,
        pageSize,
    }

    const systemQuery = useQuery({
        queryKey: ['operation-logs', 'list', tab, keyword, ip, startDate, endDate, page],
        queryFn: ({ signal }) => systemService.list(queryInput, signal),
        enabled: !isLoginTab,
    })

    const loginQuery = useQuery({
        queryKey: ['login-logs', 'list', keyword, page],
        queryFn: ({ signal }) =>
            loginLogService.list({ ...(keyword.length > 0 ? { keyword } : {}), page, pageSize }, signal),
        enabled: isLoginTab,
    })

    const detailQuery = useQuery({
        queryKey: ['operation-logs', 'detail', detailId],
        queryFn: ({ signal }) => systemService.detail(detailId ?? 0, signal),
        enabled: detailId !== null && !isLoginTab,
    })

    const activeQuery = isLoginTab ? loginQuery : systemQuery
    const total = activeQuery.data?.total ?? 0

    const setTab = (next: LogTabType): void => {
        setTabState(next)
        setDetailId(null)
        reset()
    }

    const setKeyword = (next: string): void => {
        setKeywordState(next)
        reset()
    }

    const setIp = (next: string): void => {
        setIpState(next)
        reset()
    }

    const setStartDate = (next: string): void => {
        setStartDateState(next)
        reset()
    }

    const setEndDate = (next: string): void => {
        setEndDateState(next)
        reset()
    }

    return {
        tab,
        setTab,
        page,
        setPage,
        totalPages: getTotalPages(total),
        queryInput,
        keyword,
        setKeyword,
        ip,
        setIp,
        startDate,
        setStartDate,
        endDate,
        setEndDate,
        list: activeQuery.data?.list ?? [],
        total,
        isLoading: activeQuery.isLoading,
        error: toErrorMessage(activeQuery.error, t('logging.toast.listFailed')),
        refresh: () => void activeQuery.refetch(),
        isDetailOpen: detailId !== null && !isLoginTab,
        detail: detailQuery.data ?? null,
        isDetailLoading: detailId !== null && detailQuery.isLoading,
        detailError: toErrorMessage(detailQuery.error, t('logging.toast.detailFailed')),
        openDetail: setDetailId,
        closeDetail: () => setDetailId(null),
    }
}
