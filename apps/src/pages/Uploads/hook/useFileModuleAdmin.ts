/**
 * 文件模块目录管理 Hook：封装管理端全量目录查询、模块新增/更新、删除与声明同步。
 * 复用约定：数据经 fileService 管理端点，TanStack Query 以 file-modules 前缀缓存，写操作成功后失效目录与文件缓存。
 * 关键约束：管理端点要求 file:manage 会话；版本号随编辑回传做 CAS 冲突提示；同步仅新增缺失项不覆盖已有配置。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { fileService } from '@apps/services'
import type { FileModuleAdminItem, FileModuleDefinition, FileModuleUpsertInput } from '@packages/contracts'

export interface UseFileModuleAdminResult {
    items: FileModuleAdminItem[]
    isLoading: boolean
    error: string | null
    actionError: string | null
    isSubmitting: boolean
    clearActionError: () => void
    upsert: (input: FileModuleUpsertInput) => void
    remove: (key: string) => void
    sync: (modules: readonly FileModuleDefinition[]) => void
}

const ADMIN_QUERY_KEY = ['file-modules', 'admin'] as const

export function useFileModuleAdmin(): UseFileModuleAdminResult {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const query = useQuery({
        queryKey: ADMIN_QUERY_KEY,
        queryFn: () => fileService.moduleAdminList(),
        staleTime: 15_000,
    })

    const handleError = (error: unknown): void => {
        const message = error instanceof Error && error.message.length > 0 ? error.message : '操作失败'
        setActionError(message)
        toast.error(message)
    }

    const invalidate = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['file-modules'] })
        await queryClient.invalidateQueries({ queryKey: ['file-files'] })
    }

    const upsertMutation = useMutation({
        mutationFn: (input: FileModuleUpsertInput) => fileService.moduleUpsert(input),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            toast.success('模块目录已保存')
        },
        onError: handleError,
    })

    const removeMutation = useMutation({
        mutationFn: (key: string) => fileService.moduleDelete(key),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            toast.success('模块已删除')
        },
        onError: handleError,
    })

    const syncMutation = useMutation({
        mutationFn: (modules: readonly FileModuleDefinition[]) => fileService.moduleSync(modules),
        onSuccess: async (result) => {
            setActionError(null)
            await invalidate()
            toast.success(`声明同步完成：新增 ${result.inserted} 项，跳过 ${result.skipped} 项`)
        },
        onError: handleError,
    })

    return {
        items: query.data?.items ?? [],
        isLoading: query.isLoading,
        error: query.error instanceof Error ? query.error.message : null,
        actionError,
        isSubmitting: upsertMutation.isPending || removeMutation.isPending || syncMutation.isPending,
        clearActionError: () => setActionError(null),
        upsert: (input) => upsertMutation.mutate(input),
        remove: (key) => removeMutation.mutate(key),
        sync: (modules) => syncMutation.mutate(modules),
    }
}
