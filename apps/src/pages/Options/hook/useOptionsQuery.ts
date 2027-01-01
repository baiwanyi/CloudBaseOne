/**
 * 系统配置查询 Hook：封装管理端分组配置读取与表格行展平。
 * 复用约定：queryKey 遵循 [resource, ...params, 'list'] 约定，数据经 optionsAdminService 读取。
 * 关键约束：仅使用会话鉴权端点，保留读取错误原文，空分组兜底为空列表。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useTranslation } from '@apps/hooks'
import { optionsAdminService, type OptionDto, type OptionGroupMap } from '@apps/services'

const LIST_KEY = ['options', 'admin', 'list'] as const

export interface UseOptionsQueryResult {
    rows: OptionDto[]
    isLoading: boolean
    error: string | null
    refresh: () => void
}

const flattenOptionGroups = (groups: OptionGroupMap): OptionDto[] => Object.values(groups).flatMap((items) => items)

export const useOptionsQuery = (): UseOptionsQueryResult => {
    const { t } = useTranslation()
    const query = useQuery({
        queryKey: LIST_KEY,
        queryFn: ({ signal }) => optionsAdminService.listGrouped({ signal }),
        staleTime: 30_000,
    })

    const rows = useMemo(() => flattenOptionGroups(query.data?.groups ?? {}), [query.data])

    return {
        rows,
        isLoading: query.isLoading,
        error: query.error
            ? query.error instanceof Error
                ? query.error.message
                : t('options.toast.listFailed')
            : null,
        refresh: () => void query.refetch(),
    }
}
