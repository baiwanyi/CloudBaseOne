/**
 * 菜单显示控制 Hook：按侧边栏菜单顺序读取全部菜单项，并通过发布状态切换显示隐藏。
 * 复用约定：顺序与标题取 /admin/menus，发布状态取 /admin/list，写操作经 /admin/publish；成功后按资源前缀失效缓存。
 * 关键约束：切换显示要求 content:update 权限；仅 published 菜单会出现在公开列表；失败保留原状态并展示原始错误信息。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { contentAdminService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'

export interface MenuVisibilityItem {
    id: number
    title: string
    isVisible: boolean
}

export interface UseMenuVisibilityResult {
    items: MenuVisibilityItem[]
    isLoading: boolean
    error: string | null
    pendingId: number | null
    toggleVisibility: (id: number, isVisible: boolean) => void
}

const LIST_KEY = ['content', 'admin', 'list', 'menu', 'list'] as const
const MENUS_KEY = ['content', 'admin', 'menus', 'list'] as const

export const useMenuVisibility = (isEnabled: boolean): UseMenuVisibilityResult => {
    const queryClient = useQueryClient()
    const menuQuery = useQuery({
        queryKey: MENUS_KEY,
        queryFn: ({ signal }) => contentAdminService.menus({ signal }),
        enabled: isEnabled,
        staleTime: 30_000,
    })
    const statusQuery = useQuery({
        queryKey: LIST_KEY,
        queryFn: ({ signal }) => contentAdminService.list('menu', '', { signal }),
        enabled: isEnabled,
        staleTime: 30_000,
    })

    const mutation = useMutation({
        mutationFn: ({ id, isVisible }: { id: number; isVisible: boolean }) =>
            contentAdminService.publish(id, isVisible ? 'published' : 'draft'),
        onSuccess: async (_data, variables) => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ['content', 'admin', 'menus'] }),
                queryClient.invalidateQueries({ queryKey: ['content', 'admin', 'list'] }),
                queryClient.invalidateQueries({ queryKey: ['content', 'public', 'menus', 'list'] }),
            ])
            toastSuccess(variables.isVisible ? '已显示菜单' : '已隐藏菜单')
        },
        onError: (err: unknown) => toastFailure(err instanceof Error ? err.message : '操作失败'),
    })

    const statusBySlug = new Map<string, string>(
        (statusQuery.data?.items ?? []).map((item) => [item.slug, item.status]),
    )
    const items: MenuVisibilityItem[] = (menuQuery.data?.items ?? []).map((item) => ({
        id: item.id,
        title: item.title,
        isVisible: statusBySlug.get(item.path) === 'published',
    }))

    const queryError = menuQuery.error ?? statusQuery.error
    const toggleVisibility = (id: number, isVisible: boolean): void => {
        mutation.mutate({ id, isVisible })
    }

    return {
        items,
        isLoading: menuQuery.isLoading || statusQuery.isLoading,
        error: queryError ? `获取菜单失败：${queryError instanceof Error ? queryError.message : '请稍后重试'}` : null,
        pendingId: mutation.isPending ? (mutation.variables?.id ?? null) : null,
        toggleVisibility,
    }
}
