/**
 * 缩略图尺寸 Hook：读取公开的缩略图尺寸配置并按场景解析为显示宽高。
 * 复用约定：经 fetchPublicOptions 与 TanStack Query 批量读取公开白名单键，解析复用 @apps/utils 的 resolveThumbnailSizes。
 * 关键约束：配置未加载、缺失或格式非法时回退默认尺寸（文章/页面 800x800，分类/标签 300x300），不阻塞渲染。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { fetchPublicOptions } from '@apps/services/options.service'
import { resolveThumbnailSizes } from '@apps/utils'
import { THUMBNAIL_SIZE_OPTION_KEYS, type ThumbnailScene, type ThumbnailSizeValue } from '@packages/contracts'

const QUERY_KEY = ['options', 'public', [...THUMBNAIL_SIZE_OPTION_KEYS].sort()] as const

/** 读取公开缩略图尺寸配置，返回按 post/page/category/tag 解析的显示尺寸 */
export function useThumbnailSizes(): Readonly<Record<ThumbnailScene, ThumbnailSizeValue>> {
    const query = useQuery({
        queryKey: QUERY_KEY,
        queryFn: ({ signal }) => fetchPublicOptions(THUMBNAIL_SIZE_OPTION_KEYS, { signal }),
        staleTime: 60_000,
    })
    return useMemo(() => resolveThumbnailSizes(query.data ?? {}), [query.data])
}
