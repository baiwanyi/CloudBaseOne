/**
 * 套餐用量子域 Query Hook：读取 CloudBase 环境、费用、存储与资源点用量并管理手动刷新冷却。
 * 复用约定：复用 dashboardService 与 @packages/contracts 的 CloudbaseInfoData 契约，由 TanStack Query 定时轮询。
 * 关键约束：管理 API 凭证缺失时后端返回 isLive=false 的降级快照；手动刷新以 force=1 绕过上游缓存，失败时允许立即重试。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { dashboardService } from '@apps/services'
import type { CloudbaseInfoData } from '@packages/contracts'

const REFRESH_COOLDOWN_MS = 30_000

export interface UsePackageUsageQueryResult {
    data: CloudbaseInfoData | undefined
    isLoading: boolean
    isError: boolean
    isRefetching: boolean
    cooldownLeft: number
    handleRefresh: () => void
}

export const usePackageUsageQuery = (refreshInterval: number): UsePackageUsageQueryResult => {
    const forceNextRef = useRef(false)
    const [lastRefreshAt, setLastRefreshAt] = useState(0)
    const [cooldownLeft, setCooldownLeft] = useState(0)

    const { data, isLoading, isError, isRefetching, refetch } = useQuery({
        queryKey: ['dashboard', 'package-usage', 'detail'],
        queryFn: ({ signal }) => {
            const shouldForce = forceNextRef.current
            forceNextRef.current = false
            return dashboardService.packageUsage(shouldForce, signal)
        },
        refetchInterval: refreshInterval * 1000,
    })

    useEffect(() => {
        if (lastRefreshAt === 0) return
        const intervalId = setInterval(() => {
            const left = Math.max(0, Math.ceil((REFRESH_COOLDOWN_MS - (Date.now() - lastRefreshAt)) / 1000))
            setCooldownLeft(left)
            if (left <= 0) clearInterval(intervalId)
        }, 1000)
        return () => clearInterval(intervalId)
    }, [lastRefreshAt])

    const handleRefresh = (): void => {
        const elapsed = Date.now() - lastRefreshAt
        if (lastRefreshAt !== 0 && !isError && elapsed < REFRESH_COOLDOWN_MS) return
        setLastRefreshAt(Date.now())
        setCooldownLeft(Math.ceil(REFRESH_COOLDOWN_MS / 1000))
        forceNextRef.current = true
        void refetch()
    }

    return { data, isLoading, isError, isRefetching, cooldownLeft, handleRefresh }
}
