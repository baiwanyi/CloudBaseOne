/**
 * 文件列表 Hook：封装文件分页查询、模块/关键词筛选、用量统计、详情查询与删除。
 * 复用约定：数据与写入经 fileService，成功后失效 file-files 缓存；筛选变化重置页码；模块目录来自服务端公开端点。
 * 关键约束：删除被引用文件由服务端拒绝并以 409 透出；详情与删除共用 file-files 查询键前缀。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { useDebounce, useFileModules, usePagination } from '@apps/hooks'
import type { FileDetail, FileItem, FileModule, FileModuleOption, FileUsageResult } from '@packages/contracts'
import { fileService } from '../services/file.service'

export interface UseFilesResult {
    items: FileItem[]
    modules: FileModuleOption[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    moduleFilter: FileModule | undefined
    setModuleFilter: (module: FileModule | undefined) => void
    keyword: string
    setKeyword: (keyword: string) => void
    usage: FileUsageResult | null
    detail: FileDetail | null
    isDetailLoading: boolean
    isDetailOpen: boolean
    openDetail: (id: number) => void
    closeDetail: () => void
    handleDelete: (id: number) => void
    isDeleting: boolean
    actionError: string | null
    clearActionError: () => void
}

export const useFiles = (): UseFilesResult => {
    const queryClient = useQueryClient()
    const { page, setPage, getTotalPages, reset } = usePagination(1, 20)
    const [moduleFilter, setModuleFilterState] = useState<FileModule | undefined>(undefined)
    const [keyword, setKeywordState] = useState('')
    const [detailId, setDetailId] = useState<number | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const debouncedKeyword = useDebounce(keyword, 300).trim()
    const listQuery = useQuery({
        queryKey: ['file-files', 'list', page, moduleFilter ?? 'all', debouncedKeyword],
        queryFn: () =>
            fileService.list({
                page,
                pageSize: 20,
                ...(moduleFilter === undefined ? {} : { module: moduleFilter }),
                ...(debouncedKeyword.length > 0 ? { keyword: debouncedKeyword } : {}),
            }),
    })
    const usageQuery = useQuery({
        queryKey: ['file-files', 'usage'],
        queryFn: () => fileService.usage(),
    })
    const { items: modules } = useFileModules()
    const detailQuery = useQuery({
        queryKey: ['file-files', 'detail', detailId],
        queryFn: () => fileService.get(detailId ?? 0),
        enabled: detailId !== null,
    })
    const deleteMutation = useMutation({
        mutationFn: (id: number) => fileService.remove(id),
        onSuccess: async (result) => {
            setActionError(null)
            setDetailId((current) => (current === result.id ? null : current))
            await queryClient.invalidateQueries({ queryKey: ['file-files'] })
            toast.success('文件已删除')
        },
        onError: (error: unknown) => {
            const message = error instanceof Error && error.message.length > 0 ? error.message : '文件删除失败'
            setActionError(message)
            toast.error(message)
        },
    })
    return {
        items: listQuery.data?.items ?? [],
        modules,
        isLoading: listQuery.isLoading,
        error: listQuery.error instanceof Error ? listQuery.error.message : null,
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
        moduleFilter,
        setModuleFilter: (module) => {
            setModuleFilterState(module)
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
        handleDelete: (id) => deleteMutation.mutate(id),
        isDeleting: deleteMutation.isPending,
        actionError,
        clearActionError: () => setActionError(null),
    }
}
