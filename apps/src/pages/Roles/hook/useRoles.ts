/**
 * 角色权限 Hook：以 TanStack Query 管理角色列表、权限字典与角色写操作。
 * 复用约定：queryKey 遵循 [resource, ...params, 'list']；所有写操作成功后失效角色列表，刷新用户数与权限视图。
 * 关键约束：内置 admin 角色权限由字典全量决定，界面禁止覆盖；角色删除受内置角色与用户绑定约束。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { adminRoleService } from '@apps/services'
import type { PermissionItem, RoleCreateInput, RoleItem, RolePermissionsInput, RoleUpdateInput } from '@packages/contracts'

export interface UseRolesResult {
    readonly list: readonly RoleItem[]
    readonly permissions: readonly PermissionItem[]
    readonly isLoading: boolean
    readonly error: string | null
    readonly refresh: () => void
    readonly createRole: (input: RoleCreateInput) => Promise<void>
    readonly updateRole: (input: RoleUpdateInput) => Promise<void>
    readonly deleteRole: (key: string) => Promise<void>
    readonly assignPermissions: (input: RolePermissionsInput) => Promise<void>
}

export function useRoles(): UseRolesResult {
    const queryClient = useQueryClient()

    const rolesQuery = useQuery({
        queryKey: ['roles', 'list'],
        queryFn: () => adminRoleService.list(),
    })

    const permissionsQuery = useQuery({
        queryKey: ['permissions', 'list'],
        queryFn: () => adminRoleService.permissions(),
    })

    const invalidateRoles = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['roles', 'list'] })
    }

    const createMutation = useMutation({
        mutationFn: (input: RoleCreateInput) => adminRoleService.create(input),
        onSuccess: () => void invalidateRoles(),
    })

    const updateMutation = useMutation({
        mutationFn: (input: RoleUpdateInput) => adminRoleService.update(input),
        onSuccess: () => void invalidateRoles(),
    })

    const deleteMutation = useMutation({
        mutationFn: (key: string) => adminRoleService.remove(key),
        onSuccess: () => void invalidateRoles(),
    })

    const permissionMutation = useMutation({
        mutationFn: (input: RolePermissionsInput) => adminRoleService.assignPermissions(input),
        onSuccess: () => void invalidateRoles(),
    })

    return {
        list: rolesQuery.data ?? [],
        permissions: permissionsQuery.data ?? [],
        isLoading: rolesQuery.isLoading,
        error: rolesQuery.error === null ? null : '获取角色列表失败',
        refresh: () => {
            void rolesQuery.refetch()
            void permissionsQuery.refetch()
        },
        createRole: async (input) => { await createMutation.mutateAsync(input) },
        updateRole: async (input) => { await updateMutation.mutateAsync(input) },
        deleteRole: async (key) => { await deleteMutation.mutateAsync(key) },
        assignPermissions: async (input) => { await permissionMutation.mutateAsync(input) },
    }
}
