/**
 * 公开菜单 Hook：用 TanStack Query 读取数据库中已发布的后台菜单。
 * 复用约定：菜单数据走内容服务的公开端点，queryKey 遵循 [resource, 'list'] 约定。
 * 关键约束：不读取会话凭据，权限过滤由侧边栏在渲染阶段完成。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { publicContentService } from '@apps/services'
import type { MenuItem } from '@packages/contracts'

export function usePublicMenus(): {
    items: MenuItem[]
    isLoading: boolean
    error: string | null
} {
    const query = useQuery({
        queryKey: ['content', 'public', 'menus', 'list'],
        queryFn: ({ signal }) => publicContentService.menus({ signal }),
        staleTime: 30_000,
    })
    return {
        items: query.data?.items ?? [],
        isLoading: query.isLoading,
        error: query.error ? '获取菜单失败' : null,
    }
}
