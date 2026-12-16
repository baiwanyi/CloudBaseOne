/**
 * 站点元信息 Hook：以 TanStack Query 管理 /site/meta 拉取与缓存。
 * 复用约定：失败或字段缺失时回退 APP_INFO，布局仍可渲染；queryFn 透传 signal 支持取消。
 * 关键约束：仅做展示用途，不返回任何敏感信息；默认立即获取，可配置关闭。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { API_BASE_URL } from '@apps/cloudbase'
import { APP_INFO } from '@apps/utils'

interface SiteMetaInfo {
    name: string
    description: string | null
    keywords: string | null
}

const FALLBACK_INFO: SiteMetaInfo = {
    name: APP_INFO.name,
    description: null,
    keywords: null,
}

async function fetchSiteMeta(signal: AbortSignal): Promise<SiteMetaInfo> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 5000)
    try {
        const timeoutSignal = controller.signal
        const combinedSignal =
            typeof AbortSignal.any === 'function'
                ? AbortSignal.any([signal, timeoutSignal])
                : signal
        const response = await fetch(`${API_BASE_URL}/site/meta`, {
            signal: combinedSignal,
            credentials: 'include',
        })
        if (!response.ok) throw new Error('获取站点元信息失败')
        const raw: unknown = await response.json()
        if (!raw || typeof raw !== 'object') throw new Error('站点元信息格式错误')
        const data = raw as Record<string, unknown>
        return {
            name:
                typeof data.appname === 'string' && data.appname.trim()
                    ? data.appname
                    : APP_INFO.name,
            description:
                typeof data.description === 'string' ? data.description : null,
            keywords: typeof data.keywords === 'string' ? data.keywords : null,
        }
    } finally {
        clearTimeout(timeout)
    }
}

interface UseSiteMetaOptions {
    immediate?: boolean
}

/** 读取站点元信息；immediate=false 时不主动请求，使用回退值 */
export function useSiteMeta(options?: UseSiteMetaOptions): {
    appInfo: SiteMetaInfo
    isLoading: boolean
    error: string | null
    refresh: () => void
} {
    const shouldFetchImmediately = options?.immediate ?? true
    const query = useQuery({
        queryKey: ['site-meta'],
        queryFn: ({ signal }) => fetchSiteMeta(signal),
        enabled: shouldFetchImmediately,
        staleTime: 60_000,
        placeholderData: FALLBACK_INFO,
    })
    return {
        appInfo: query.data ?? FALLBACK_INFO,
        isLoading: query.isLoading,
        error: query.error ? '获取站点元信息失败' : null,
        refresh: () => void query.refetch(),
    }
}
