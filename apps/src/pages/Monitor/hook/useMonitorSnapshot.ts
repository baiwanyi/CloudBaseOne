/**
 * 网关监控快照查询 Hook：读取 system 云函数实例的实时内存指标。
 * 复用约定：使用 TanStack Query 缓存与取消信号，数据经 dashboardService 从统一请求内核获取。
 * 关键约束：指标取自单实例内存，实例回收后重新计数；展示型数据失败不即时重试，靠 60 秒轮询自然恢复。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { dashboardService } from '@apps/services'
import type { MetricsSnapshot } from '@packages/contracts'

const METRICS_STALE_TIME = 30_000
const REFRESH_INTERVAL_MS = 60_000

export interface UseMonitorSnapshotResult {
    data: MetricsSnapshot | undefined
    isLoading: boolean
    isError: boolean
    isRefetching: boolean
    refetch: () => Promise<unknown>
}

export const useMonitorSnapshot = (): UseMonitorSnapshotResult => {
    const query = useQuery({
        queryKey: ['monitor', 'snapshot'],
        queryFn: ({ signal }) => dashboardService.monitor(signal),
        refetchInterval: REFRESH_INTERVAL_MS,
        staleTime: METRICS_STALE_TIME,
        retry: 0,
    })
    return {
        data: query.data,
        isLoading: query.isLoading,
        isError: query.isError,
        isRefetching: query.isRefetching,
        refetch: query.refetch,
    }
}
