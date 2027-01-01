/**
 * 文件列表查询 Hook：管理分页、搜索、多模块筛选与列表、用量、详情读取。
 * 复用约定：分页状态由 usePagination 管理，业务数据经 @apps/services 的 fileService 获取；模块目录由 useFileModules 提供。
 * 关键约束：缓存键按 [resource, ...params, 'list' | 'detail'] 组织；搜索或筛选变更重置页码；列表空值兜底为 []，总页数至少为 1。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { useDebounce, useFileModules, usePagination, useTranslation } from '@apps/hooks'
import { fileService } from '@apps/services'
import type { FileDetail, FileItem, FileModule, FileModuleOption, FileUsageResult } from '@packages/contracts'
import { toErrorDetail, toErrorText } from '@packages/shared-utils/errorText'

const FILE_PAGE_SIZE = 20

export interface UseFilesQueryResult {
    items: FileItem[]
    modules: FileModuleOption[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    moduleFilter: FileModule[]
    setModuleFilter: Dispatch<SetStateAction<FileModule[]>>
    keyword: string
    setKeyword: (keyword: string) => void
    usage: FileUsageResult | null
    detail: FileDetail | null
    isDetailLoading: boolean
    isDetailOpen: boolean
    openDetail: (id: number) => void
    closeDetail: () => void
}

export const useFilesQuery = (): UseFilesQueryResult => {
    const { t } = useTranslation()
    const { page, setPage, getTotalPages, reset } = usePagination(1, FILE_PAGE_SIZE)
    const [moduleFilter, setModuleFilterState] = useState<FileModule[]>([])
    const [keyword, setKeywordState] = useState('')
    const [detailId, setDetailId] = useState<number | null>(null)
    const debouncedKeyword = useDebounce(keyword, 300).trim()
    const sortedModules = [...moduleFilter].sort().join(',')
    const listQuery = useQuery({
        queryKey: ['file-files', page, sortedModules === '' ? 'all' : sortedModules, debouncedKeyword, 'list'],
        queryFn: ({ signal }) =>
            fileService.list(
                {
                    page,
                    pageSize: FILE_PAGE_SIZE,
                    ...(moduleFilter.length === 0 ? {} : { modules: moduleFilter }),
                    ...(debouncedKeyword.length > 0 ? { keyword: debouncedKeyword } : {}),
                },
                { signal },
            ),
    })
    const usageQuery = useQuery({
        queryKey: ['file-files', 'usage'],
        queryFn: ({ signal }) => fileService.usage(signal),
    })
    const { items: modules } = useFileModules()
    const detailQuery = useQuery({
        queryKey: ['file-files', detailId, 'detail'],
        queryFn: ({ signal }) => fileService.get(detailId ?? 0, { signal }),
        enabled: detailId !== null,
    })

    return {
        items: listQuery.data?.items ?? [],
        modules,
        isLoading: listQuery.isLoading,
        error:
            listQuery.error === null ? null : toErrorDetail(toErrorText(listQuery.error), t('files.toast.listFailed')),
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
        moduleFilter,
        setModuleFilter: (update: SetStateAction<FileModule[]>): void => {
            setModuleFilterState(update)
            reset()
        },
        keyword,
        setKeyword: (value) => {
            setKeywordState(value)
            reset()
        },
        usage: usageQuery.data ?? null,
        detail: detailQuery.data ?? null,
        isDetailLoading: detailId !== null && detailQuery.isLoading,
        isDetailOpen: detailId !== null,
        openDetail: (id) => setDetailId(id),
        closeDetail: () => setDetailId(null),
    }
}
