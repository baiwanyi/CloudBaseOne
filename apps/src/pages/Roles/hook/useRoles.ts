/**
 * 角色矩阵 Hook：以 TanStack Query 读取固定 6 角色与权限矩阵（只读）。
 * 复用约定：queryKey 遵循 [resource, ..., 'list']；数据经 adminRoleService.matrix 获取。
 * 关键约束：角色为平台固定 6 个 code，不提供创建、删除或权限覆盖操作。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { adminRoleService } from '@apps/services'

export interface RoleMatrixRow {
    readonly key: string
    readonly name: string
    readonly permissions: readonly string[]
}

export interface UseRolesResult {
    readonly roles: readonly RoleMatrixRow[]
    readonly isLoading: boolean
    readonly error: string | null
    readonly refresh: () => void
}

export function useRoles(): UseRolesResult {
    const query = useQuery({
        queryKey: ['roles', 'matrix', 'list'],
        queryFn: () => adminRoleService.matrix(),
    })
    return {
        roles: query.data ?? [],
        isLoading: query.isLoading,
        error: query.error === null ? null : '获取角色矩阵失败',
        refresh: () => void query.refetch(),
    }
}
