/**
 * 文件归属模块公共 Hook：读取服务端启用目录并按模块计算生效上传策略。
 * 复用约定：数据经 fileService 访问文件域公开端点，TanStack Query 按 file-modules 前缀缓存，模块策略由服务端合并全局上限。
 * 关键约束：模块目录与策略以服务端为准，前端不得自行放大全局白名单；未传模块时返回全局策略。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { fileService } from '@apps/services'
import type { FileModule, FileModuleOption, FileUploadPolicy } from '@packages/contracts'

export interface UseFileModulesResult {
    items: FileModuleOption[]
    isLoading: boolean
    error: string | null
}

export interface UseUploadPolicyResult {
    policy: FileUploadPolicy | null
    isLoading: boolean
    error: string | null
}

/** 读取已启用的文件归属模块目录 */
export function useFileModules(): UseFileModulesResult {
    const query = useQuery({
        queryKey: ['file-modules', 'list'],
        queryFn: ({ signal }) => fileService.modules({ signal }),
        staleTime: 30_000,
    })
    return {
        items: query.data?.items ?? [],
        isLoading: query.isLoading,
        error: query.error instanceof Error ? query.error.message : null,
    }
}

/** 读取指定模块生效的上传策略；未传模块时读取全局策略 */
export function useUploadPolicy(module?: FileModule): UseUploadPolicyResult {
    const query = useQuery({
        queryKey: ['file-modules', 'policy', module ?? 'global'],
        queryFn: ({ signal }) => fileService.uploadPolicy(module, { signal }),
        staleTime: 30_000,
    })
    return {
        policy: query.data ?? null,
        isLoading: query.isLoading,
        error: query.error instanceof Error ? query.error.message : null,
    }
}
