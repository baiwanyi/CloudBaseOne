/**
 * 日志控制台 Hook：以 TanStack Query 管理系统日志、登录日志与告警轮询。
 * 复用约定：queryKey 遵循 [resource, ...params, 'list'|'detail']；导出由独立 mutation 触发。
 * 关键约束：仅经会话与 log:read 权限的端点取数，告警每 30 秒轮询；CSV 导出受服务端限流与防注入约束。
 */
'use client'

import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { loginLogService, systemService } from '@apps/services'
import type { LogTabType, LoginAlertDto, LoginLogDto, OperationLogDto } from '@packages/contracts'

const PAGE_SIZE = 20

export interface UseOperationLogsResult {
    readonly tab: LogTabType
    readonly setTab: (tab: LogTabType) => void
    readonly page: number
    readonly setPage: (page: number) => void
    readonly ip: string
    readonly setIp: (ip: string) => void
    readonly list: readonly OperationLogDto[] | readonly LoginLogDto[]
    readonly total: number
    readonly isLoading: boolean
    readonly error: string | null
    readonly alerts: readonly LoginAlertDto[]
    readonly refresh: () => void
    readonly exportCsv: () => Promise<string | null>
}

export function useOperationLogs(): UseOperationLogsResult {
    const [tab, setTab] = useState<LogTabType>('operation')
    const [page, setPage] = useState(1)
    const [ip, setIp] = useState('')

    const isLoginTab = tab === 'login'
    const logType = tab === 'login' ? undefined : tab
    const queryInput = {
        ...(logType === undefined ? {} : { type: logType }),
        ...(ip.length > 0 ? { ip } : {}),
        page,
        pageSize: PAGE_SIZE,
    }

    const systemQuery = useQuery({
        queryKey: ['operation-logs', 'list', tab, ip, page],
        queryFn: ({ signal }) => systemService.list(queryInput, signal),
        enabled: !isLoginTab,
    })

    const loginQuery = useQuery({
        queryKey: ['login-logs', 'list', ip, page],
        queryFn: ({ signal }) => loginLogService.list({ ...(ip.length > 0 ? { ip } : {}), page, pageSize: PAGE_SIZE }, signal),
        enabled: isLoginTab,
    })

    const alertsQuery = useQuery({
        queryKey: ['login-logs', 'alerts'],
        queryFn: ({ signal }) => loginLogService.alerts(signal),
        refetchInterval: 30_000,
    })

    const exportMutation = useMutation({
        mutationFn: () => systemService.exportCsv(queryInput),
    })

    const activeQuery = isLoginTab ? loginQuery : systemQuery
    const activeError = activeQuery.error === null ? null : '获取日志列表失败'

    const handleTabChange = (next: LogTabType): void => {
        setTab(next)
        setPage(1)
    }

    const handleIpChange = (next: string): void => {
        setIp(next)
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
        ip,
        setIp: handleIpChange,
        list: activeQuery.data?.list ?? [],
        total: activeQuery.data?.total ?? 0,
        isLoading: activeQuery.isLoading,
        error: activeError,
        alerts: alertsQuery.data?.list ?? [],
        refresh: () => void activeQuery.refetch(),
        exportCsv: handleExportCsv,
    }
}
