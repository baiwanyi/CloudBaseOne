/**
 * 用户管理只读查询 Hook：管理分页、关键词防抖、用户列表与角色字典查询。
 * 复用约定：分页由 usePagination 管理，queryKey 遵循 [resource, ...params, 'list']；数据经 @apps/services 获取。
 * 关键约束：关键词变化重置页码；角色字典仅在具备 system:user 权限时查询；读取错误保留原始文案。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { useDebounce, useTranslation } from '@apps/hooks'
import { usePagination } from '@apps/hooks/usePagination'
import { adminRoleService, adminUserService } from '@apps/services'
import { PermissionCode } from '@packages/contracts'
import type { AdminUserItem, RoleItem } from '@packages/contracts'

const USER_PAGE_SIZE = 20

function messageOf(error: unknown, fallback: string): string | null {
    if (error === null || error === undefined) return null
    return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

/** useUsersQuery 返回值 */
export interface UseUsersQueryResult {
    readonly page: number
    readonly setPage: (page: number) => void
    readonly totalPages: number
    readonly keyword: string
    readonly setKeyword: (keyword: string) => void
    readonly list: readonly AdminUserItem[]
    readonly total: number
    readonly roles: readonly RoleItem[]
    readonly isLoading: boolean
    readonly error: string | null
    readonly canAssignRole: boolean
    readonly refresh: () => void
}

/** 用户列表与角色字典只读查询 */
export function useUsersQuery(): UseUsersQueryResult {
    const { t } = useTranslation()
    const { page, setPage, getTotalPages, pageSize, reset } = usePagination(1, USER_PAGE_SIZE)
    const [keyword, setKeywordState] = useState('')
    const debouncedKeyword = useDebounce(keyword.trim(), 300)
    const canAssignRole = useMemo(() => getPermissionKeys().includes(PermissionCode.SYSTEM_USER), [])

    const usersQuery = useQuery({
        queryKey: ['users', 'list', page, pageSize, debouncedKeyword],
        queryFn: () =>
            adminUserService.list({
                page,
                pageSize,
                ...(debouncedKeyword.length > 0 ? { keyword: debouncedKeyword } : {}),
            }),
    })

    const rolesQuery = useQuery({
        queryKey: ['roles', 'list'],
        queryFn: () => adminRoleService.list(),
        enabled: canAssignRole,
    })

    const total = usersQuery.data?.total ?? 0

    const setKeyword = (next: string): void => {
        setKeywordState(next)
        reset()
    }

    return {
        page,
        setPage,
        totalPages: getTotalPages(total),
        keyword,
        setKeyword,
        list: usersQuery.data?.list ?? [],
        total,
        roles: rolesQuery.data ?? [],
        isLoading: usersQuery.isLoading,
        error: messageOf(usersQuery.error, t('users.toast.listFailed')),
        canAssignRole,
        refresh: () => void usersQuery.refetch(),
    }
}
