/**
 * 站点元信息 Hook：以 TanStack Query 管理系统配置的公开站点信息拉取与缓存。
 * 复用约定：数据来自公开配置批量端点，复用 fetchPublicOptions 与统一 queryClient；失败或缺失时回退 APP_INFO。
 * 关键约束：只读取公开白名单键，不返回任何敏感配置；immediate=false 时不发起请求，避免路由切换重复拉取。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { fetchPublicOptions } from '@apps/services/options.service'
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

const META_KEYS = ['site_appname', 'site_description', 'site_keywords'] as const

async function fetchSiteMeta(signal: AbortSignal): Promise<SiteMetaInfo> {
    const values = await fetchPublicOptions(META_KEYS, { signal })
    return {
        name: typeof values.site_appname === 'string' && values.site_appname.trim()
            ? values.site_appname
            : APP_INFO.name,
        description: typeof values.site_description === 'string' ? values.site_description : null,
        keywords: typeof values.site_keywords === 'string' ? values.site_keywords : null,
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
        queryKey: ['options', 'public', [...META_KEYS].sort()],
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
