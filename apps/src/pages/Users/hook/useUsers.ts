/**
 * 用户管理 Hook：以 TanStack Query 管理用户分页检索与资料、角色、删除操作。
 * 复用约定：queryKey 遵循 [resource, ...params, 'list']；写操作统一失效用户列表与角色统计缓存。
 * 关键约束：角色分配仅在会话具备 user:manage 时开放入口，服务端仍独立鉴权；删除与角色变更禁止针对当前登录账号。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { useDebounce } from '@apps/hooks'
import { adminRoleService, adminUserService, authService } from '@apps/services'
import { PermissionCode } from '@packages/contracts'
import type { AdminUserItem, AdminUserUpdateInput, RoleItem } from '@packages/contracts'

const PAGE_SIZE = 20

export interface UseUsersResult {
    readonly page: number
    readonly setPage: (page: number) => void
    readonly keyword: string
    readonly setKeyword: (keyword: string) => void
    readonly list: readonly AdminUserItem[]
    readonly total: number
    readonly roles: readonly RoleItem[]
    readonly isLoading: boolean
    readonly error: string | null
    readonly canAssignRole: boolean
    readonly refresh: () => void
    readonly updateUser: (input: AdminUserUpdateInput) => Promise<void>
    readonly deleteUser: (uid: string) => Promise<void>
    readonly assignRole: (uid: string, role: string) => Promise<void>
}

export function useUsers(): UseUsersResult {
    const queryClient = useQueryClient()
    const [page, setPage] = useState(1)
    const [keyword, setKeyword] = useState('')
    const debouncedKeyword = useDebounce(keyword.trim(), 300)
    const canAssignRole = useMemo(
        () => getPermissionKeys().includes(PermissionCode.USER_MANAGE),
        [],
    )

    const usersQuery = useQuery({
        queryKey: ['users', 'list', page, PAGE_SIZE, debouncedKeyword],
        queryFn: () => adminUserService.list({
            page,
            pageSize: PAGE_SIZE,
            ...(debouncedKeyword.length > 0 ? { keyword: debouncedKeyword } : {}),
        }),
    })

    const rolesQuery = useQuery({
        queryKey: ['roles', 'list'],
        queryFn: () => adminRoleService.list(),
        enabled: canAssignRole,
    })

    const invalidateUsers = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['users', 'list'] })
        await queryClient.invalidateQueries({ queryKey: ['roles', 'list'] })
    }

    const updateMutation = useMutation({
        mutationFn: (input: AdminUserUpdateInput) => adminUserService.update(input),
        onSuccess: () => void invalidateUsers(),
    })

    const deleteMutation = useMutation({
        mutationFn: (uid: string) => adminUserService.remove(uid),
        onSuccess: () => void invalidateUsers(),
    })

    const roleMutation = useMutation({
        mutationFn: ({ uid, role }: { uid: string; role: string }) => authService.assignRole(uid, role),
        onSuccess: () => void invalidateUsers(),
    })

    const handleSetPage = (next: number): void => {
        setPage(Math.max(1, next))
    }

    const handleSetKeyword = (next: string): void => {
        setKeyword(next)
        setPage(1)
    }

    return {
        page,
        setPage: handleSetPage,
        keyword,
        setKeyword: handleSetKeyword,
        list: usersQuery.data?.list ?? [],
        total: usersQuery.data?.total ?? 0,
        roles: rolesQuery.data ?? [],
        isLoading: usersQuery.isLoading,
        error: usersQuery.error === null ? null : '获取用户列表失败',
        canAssignRole,
        refresh: () => void usersQuery.refetch(),
        updateUser: async (input) => { await updateMutation.mutateAsync(input) },
        deleteUser: async (uid) => { await deleteMutation.mutateAsync(uid) },
        assignRole: async (uid, role) => { await roleMutation.mutateAsync({ uid, role }) },
    }
}
