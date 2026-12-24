/**
 * 管理端菜单 Hook：用 TanStack Query 管理数据库菜单项的列表、写入与删除。
 * 复用约定：菜单数据经内容管理服务访问，queryKey 遵循 [resource, 'list'] 约定。
 * 关键约束：写操作走会话鉴权端点，成功后统一失效菜单列表缓存。
 */
'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { contentAdminService } from '@apps/services'
import type { MenuItem, MenuUpsertInput } from '@packages/contracts'

const LIST_KEY = ['content', 'admin', 'menus', 'list'] as const

interface MutationResult {
    ok: boolean
    error: string | null
}

export function useMenuAdmin(): {
    items: MenuItem[]
    isLoading: boolean
    error: string | null
    refresh: () => void
    upsert: (input: MenuUpsertInput) => Promise<MutationResult>
    remove: (id: number) => Promise<MutationResult>
} {
    const queryClient = useQueryClient()
    const query = useQuery({
        queryKey: LIST_KEY,
        queryFn: ({ signal }) => contentAdminService.menus({ signal }),
        staleTime: 30_000,
    })

    const runMutation = (task: () => Promise<unknown>): Promise<MutationResult> => task()
        .then(async () => {
            await queryClient.invalidateQueries({ queryKey: LIST_KEY })
            await queryClient.invalidateQueries({ queryKey: ['content', 'public', 'menus', 'list'] })
            return { ok: true, error: null }
        })
        .catch((error: unknown) => ({
            ok: false,
            error: error instanceof Error ? error.message : '操作失败',
        }))

    return {
        items: query.data?.items ?? [],
        isLoading: query.isLoading,
        error: query.error ? '获取菜单失败' : null,
        refresh: () => void query.refetch(),
        upsert: (input) => runMutation(() => contentAdminService.menuUpsert(input)),
        remove: (id) => runMutation(() => contentAdminService.menuRemove(id)),
    }
}
