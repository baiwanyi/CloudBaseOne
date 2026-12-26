/**
 * 日志控制台 Hook：以 TanStack Query 管理运维日志列表、详情、CSV 导出与登录流水查询。
 * 复用约定：queryKey 遵循 [resource, ...params, 'list'|'detail']；系统日志经 systemService 调用 /system/logs，登录流水经 /auth/admin/loginLogs。
 * 关键约束：仅经 system:log 权限端点取数；筛选变化重置页码；导出为显式操作并携带确认标记。
 */
'use client'

import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { loginLogService, systemService } from '@apps/services'
import type {
    LogTabType,
    LoginLogDto,
    OperationLogDetailDto,
    OperationLogDto,
} from '@packages/contracts'

const PAGE_SIZE = 20

export interface UseOperationLogsResult {
    readonly tab: LogTabType
    readonly setTab: (tab: LogTabType) => void
    readonly page: number
    readonly setPage: (page: number) => void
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
    readonly exportCsv: () => Promise<string | null>
    readonly isDetailOpen: boolean
    readonly detail: OperationLogDetailDto | null
    readonly isDetailLoading: boolean
    readonly detailError: string | null
    readonly openDetail: (id: number) => void
    readonly closeDetail: () => void
}

export function useOperationLogs(): UseOperationLogsResult {
    const [tab, setTab] = useState<LogTabType>('operation')
    const [page, setPage] = useState(1)
    const [keyword, setKeyword] = useState('')
    const [ip, setIp] = useState('')
    const [startDate, setStartDate] = useState('')
    const [endDate, setEndDate] = useState('')
    const [detailId, setDetailId] = useState<number | null>(null)

    const isLoginTab = tab === 'login'
    const logType = tab === 'login' ? undefined : tab
    const queryInput = {
        ...(logType === undefined ? {} : { type: logType }),
        ...(keyword.length > 0 ? { keyword } : {}),
        ...(ip.length > 0 ? { ip } : {}),
        ...(startDate.length > 0 ? { startDate } : {}),
        ...(endDate.length > 0 ? { endDate } : {}),
        page,
        pageSize: PAGE_SIZE,
    }

    const systemQuery = useQuery({
        queryKey: ['operation-logs', 'list', tab, keyword, ip, startDate, endDate, page],
        queryFn: ({ signal }) => systemService.list(queryInput, signal),
        enabled: !isLoginTab,
    })

    const loginQuery = useQuery({
        queryKey: ['login-logs', 'list', keyword, page],
        queryFn: ({ signal }) =>
            loginLogService.list({ ...(keyword.length > 0 ? { keyword } : {}), page, pageSize: PAGE_SIZE }, signal),
        enabled: isLoginTab,
    })

    const detailQuery = useQuery({
        queryKey: ['operation-logs', 'detail', detailId],
        queryFn: ({ signal }) => systemService.detail(detailId ?? 0, signal),
        enabled: detailId !== null && !isLoginTab,
    })

    const exportMutation = useMutation({
        mutationFn: () => systemService.exportCsv(queryInput),
    })

    const activeQuery = isLoginTab ? loginQuery : systemQuery
    const activeError =
        activeQuery.error === null || activeQuery.error === undefined
            ? null
            : activeQuery.error instanceof Error && activeQuery.error.message.length > 0
              ? activeQuery.error.message
              : '获取日志列表失败'
    const detailError =
        detailQuery.error === null || detailQuery.error === undefined
            ? null
            : detailQuery.error instanceof Error && detailQuery.error.message.length > 0
              ? detailQuery.error.message
              : '获取日志详情失败'

    const handleTabChange = (next: LogTabType): void => {
        setTab(next)
        setPage(1)
        setDetailId(null)
    }

    const handleKeywordChange = (next: string): void => {
        setKeyword(next)
        setPage(1)
    }

    const handleIpChange = (next: string): void => {
        setIp(next)
        setPage(1)
    }

    const handleStartDateChange = (next: string): void => {
        setStartDate(next)
        setPage(1)
    }

    const handleEndDateChange = (next: string): void => {
        setEndDate(next)
        setPage(1)
    }

    const handleExportCsv = async (): Promise<string | null> => {
        const result = await exportMutation.mutateAsync()
        const blob = new Blob([`\uFEFF${result.csv}`], { type: 'text/csv;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = result.filename
        link.click()
        URL.revokeObjectURL(url)
        return result.filename
    }

    return {
        tab,
        setTab: handleTabChange,
        page,
        setPage,
        keyword,
        setKeyword: handleKeywordChange,
        ip,
        setIp: handleIpChange,
        startDate,
        setStartDate: handleStartDateChange,
        endDate,
        setEndDate: handleEndDateChange,
        list: activeQuery.data?.list ?? [],
        total: activeQuery.data?.total ?? 0,
        isLoading: activeQuery.isLoading,
        error: activeError,
        refresh: () => void activeQuery.refetch(),
        exportCsv: handleExportCsv,
        isDetailOpen: detailId !== null && !isLoginTab,
        detail: detailQuery.data ?? null,
        isDetailLoading: detailId !== null && detailQuery.isLoading,
        detailError,
        openDetail: (id) => setDetailId(id),
        closeDetail: () => setDetailId(null),
    }
}
