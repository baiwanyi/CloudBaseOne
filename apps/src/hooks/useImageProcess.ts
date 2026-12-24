/**
 * 图片处理配置 Hook：读取公开图片设置并生成浏览链接转换函数。
 * 复用约定：经 fetchPublicOptions 与 TanStack Query 读取公开白名单，参数构建复用 @apps/utils 纯函数。
 * 关键约束：仅对 image/* 类型且存在有效处理参数时追加 imageMogr2 查询参数；配置变更后按缓存周期生效。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { fetchPublicOptions } from '@apps/services/options.service'
import { applyImageProcess, buildImageProcessParams } from '@apps/utils'
import { IMAGE_PROCESS_OPTION_KEYS } from '@packages/contracts'

interface UseImageProcessResult {
    apply: (url: string, mimeType?: string) => string
}

const QUERY_KEY = ['options', 'public', [...IMAGE_PROCESS_OPTION_KEYS].sort()] as const

/** 读取公开图片设置，返回给图片 URL 追加 imageMogr2 参数的函数 */
export function useImageProcess(): UseImageProcessResult {
    const query = useQuery({
        queryKey: QUERY_KEY,
        queryFn: ({ signal }) => fetchPublicOptions(IMAGE_PROCESS_OPTION_KEYS, { signal }),
        staleTime: 60_000,
    })
    const params = useMemo(() => buildImageProcessParams(query.data ?? {}), [query.data])
    const apply = useCallback(
        (url: string, mimeType?: string): string => applyImageProcess(url, params, mimeType),
        [params],
    )
    return { apply }
}
