/**
 * 管理端系统配置 Hook：以 TanStack Query 管理配置列表与增删改启停。
 * 复用约定：queryKey 遵循 [resource, ...params, 'list'] 约定；写操作成功后失效列表缓存。
 * 关键约束：仅经会话鉴权的管理端点操作，不接触管理密钥；secret 明文不展示，编辑留空保持原密文。
 */
'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { optionsAdminService, type OptionDto, type OptionGroupMap } from '@apps/services'

const LIST_KEY = ['options', 'admin', 'list'] as const

interface MutationResult {
    ok: boolean
    error: string | null
}

/** 读取分组配置，404/401 等错误由 error 字段暴露 */
export function useOptionsAdmin(): {
    groups: OptionGroupMap
    isLoading: boolean
    error: string | null
    refresh: () => void
    create: (key: string, value: string) => Promise<MutationResult>
    update: (key: string, value: string, version: number) => Promise<MutationResult>
    remove: (key: string) => Promise<MutationResult>
    toggle: (key: string, version: number) => Promise<MutationResult>
} {
    const queryClient = useQueryClient()
    const query = useQuery({
        queryKey: LIST_KEY,
        queryFn: ({ signal }) => optionsAdminService.listGrouped({ signal }),
        staleTime: 30_000,
    })

    const invalidate = (): Promise<void> => queryClient.invalidateQueries({ queryKey: LIST_KEY })

    const runMutation = (
        task: () => Promise<unknown>,
    ): Promise<MutationResult> => task()
        .then(async () => {
            await invalidate()
            return { ok: true, error: null }
        })
        .catch((error: unknown) => ({
            ok: false,
            error: error instanceof Error ? error.message : '操作失败',
        }))

    const groupMap = useMemo(() => query.data?.groups ?? {}, [query.data])

    return {
        groups: groupMap,
        isLoading: query.isLoading,
        error: query.error ? '获取配置列表失败' : null,
        refresh: () => void query.refetch(),
        create: (key, value) => runMutation(() => optionsAdminService.create(key, value)),
        update: (key, value, version) => runMutation(() => optionsAdminService.update(key, value, version)),
        remove: (key) => runMutation(() => optionsAdminService.remove(key)),
        toggle: (key, version) => runMutation(() => optionsAdminService.toggle(key, version)),
    }
}

/** 展平分组映射为行列表，供表格渲染 */
export function flattenOptionGroups(groups: OptionGroupMap): OptionDto[] {
    return Object.values(groups).flatMap((items) => items)
}
