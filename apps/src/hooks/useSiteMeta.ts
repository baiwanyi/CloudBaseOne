/**
 * 站点元信息 Hook：以 TanStack Query 管理系统配置的公开站点信息拉取与缓存。
 * 复用约定：数据来自公开配置批量端点，复用 fetchPublicOptions 与统一 queryClient；APP_INFO 与 DEFAULT_LANG 仅兜底。
 * 关键约束：只读取公开白名单键，不返回任何敏感配置；immediate=false 时不发起请求，避免路由切换重复拉取。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { fetchPublicOptions, type PublicOptionValues } from '@apps/services/options.service'
import { APP_INFO } from '@apps/utils'
import { DEFAULT_LANG } from '@apps/utils/constants'

interface SiteMetaInfo {
    name: string
    slogan: string
    author: string
    copyright: string
    description: string | null
    keywords: string | null
    defaultLang: 'zh-CN' | 'en'
}

const FALLBACK_INFO: SiteMetaInfo = {
    name: APP_INFO.name,
    slogan: APP_INFO.slogan,
    author: APP_INFO.author,
    copyright: APP_INFO.copyright,
    description: null,
    keywords: null,
    defaultLang: DEFAULT_LANG,
}

const META_KEYS = [
    'site_appname',
    'site_slogan',
    'site_author',
    'site_copyright',
    'site_description',
    'site_keywords',
    'default_lang',
] as const

/** 读取非空公开配置；缺失或空白时回退常量兜底值 */
function readNonEmptyValue(values: PublicOptionValues, key: string, fallback: string): string {
    const value = values[key]
    return typeof value === 'string' && value.trim().length > 0 ? value : fallback
}

/** 将公开配置解析为站点元信息，options 优先、常量兜底 */
export function resolveSiteMeta(values: PublicOptionValues): SiteMetaInfo {
    const lang = values['default_lang']
    const name = readNonEmptyValue(values, 'site_appname', APP_INFO.name)
    return {
        name,
        slogan: readNonEmptyValue(values, 'site_slogan', APP_INFO.slogan),
        author: readNonEmptyValue(values, 'site_author', APP_INFO.author),
        copyright: readNonEmptyValue(values, 'site_copyright', APP_INFO.copyright).replaceAll('「appname」', name),
        description: typeof values['site_description'] === 'string' ? values['site_description'] : null,
        keywords: typeof values['site_keywords'] === 'string' ? values['site_keywords'] : null,
        defaultLang: lang === 'zh-CN' || lang === 'en' ? lang : DEFAULT_LANG,
    }
}

async function fetchSiteMeta(signal: AbortSignal): Promise<SiteMetaInfo> {
    return resolveSiteMeta(await fetchPublicOptions(META_KEYS, { signal }))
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
