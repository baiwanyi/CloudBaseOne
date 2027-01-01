/**
 * 安全与日志概览子域 Query Hook：汇总操作日志、错误日志、登录记录与失败登录数。
 * 复用约定：复用 systemService 与 loginLogService 只读端点，由 TanStack Query 并行聚合，结果类型取自 Dashboard.types。
 * 关键约束：仅读取脱敏后的白名单 DTO 计数，不暴露原始日志正文或用户凭证；失败不即时重试。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { loginLogService, systemService } from '@apps/services'
import type { SecurityOverviewData } from '../Dashboard.types'

export interface UseSecurityOverviewQueryResult {
    data: SecurityOverviewData | undefined
    isLoading: boolean
    isError: boolean
}

export const useSecurityOverviewQuery = (refreshInterval: number): UseSecurityOverviewQueryResult => {
    const { data, isLoading, isError } = useQuery({
        queryKey: ['dashboard', 'security-overview', 'detail'],
        queryFn: async ({ signal }) => {
            const [operations, errors, logins, failedLogins] = await Promise.all([
                systemService.list({ pageSize: 1 }, signal),
                systemService.list({ type: 'error', pageSize: 1 }, signal),
                loginLogService.list({ pageSize: 1 }, signal),
                loginLogService.list({ status: 'FAILED', pageSize: 1 }, signal),
            ])
            return {
                operations: operations.total,
                errors: errors.total,
                logins: logins.total,
                failedLogins: failedLogins.total,
            }
        },
        refetchInterval: refreshInterval * 1000,
        staleTime: 60_000,
        retry: 0,
    })

    return { data, isLoading, isError }
}
