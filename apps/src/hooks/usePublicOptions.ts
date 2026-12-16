/**
 * 公开配置 Hook：以 TanStack Query 管理公开白名单配置的批量读取与缓存。
 * 复用约定：queryFn 透传 signal 支持竞态取消，queryKey 由排序后的键集合稳定生成。
 * 关键约束：只读取公开配置，不接触任何管理端点或敏感字段；空键集合时不发起请求。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { fetchPublicOptions, type PublicOptionValues } from '@apps/services/options.service'

interface UsePublicOptionsOptions {
    enabled?: boolean
    staleTime?: number
}

/** 读取公开配置；keys 为空或 enabled=false 时不请求 */
export function usePublicOptions(
    keys: readonly string[],
    options?: UsePublicOptionsOptions,
): {
    values: PublicOptionValues
    isLoading: boolean
    error: string | null
    refresh: () => void
} {
    const normalizedKeys = useMemo(() => [...keys].sort(), [keys])
    const query = useQuery({
        queryKey: ['options', 'public', normalizedKeys],
        queryFn: ({ signal }) => fetchPublicOptions(normalizedKeys, { signal }),
        enabled: (options?.enabled ?? true) && normalizedKeys.length > 0,
        staleTime: options?.staleTime ?? 30_000,
    })
    return {
        values: query.data ?? {},
        isLoading: query.isLoading,
        error: query.error ? '获取公开配置失败' : null,
        refresh: () => void query.refetch(),
    }
}
