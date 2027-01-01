/**
 * 角色矩阵 Hook：以 TanStack Query 只读获取平台固定角色与权限矩阵。
 * 复用约定：queryKey 遵循 [resource, ...params, 'list']；数据经 adminRoleService.matrix 获取，业务类型置于 Roles.types。
 * 关键约束：角色为平台固定字典，不提供创建、删除或权限覆盖操作；读取错误保留原始文案。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslation } from '@apps/hooks'
import { adminRoleService } from '@apps/services'
import type { RoleMatrixRow } from '../Roles.types'

export interface UseRolesResult {
    readonly roles: readonly RoleMatrixRow[]
    readonly isLoading: boolean
    readonly error: string | null
    readonly refresh: () => void
}

/** 只读角色矩阵查询 */
export function useRoles(): UseRolesResult {
    const { t } = useTranslation()
    const query = useQuery({
        queryKey: ['roles', 'matrix', 'list'],
        queryFn: () => adminRoleService.matrix(),
    })
    return {
        roles: query.data ?? [],
        isLoading: query.isLoading,
        error:
            query.error instanceof Error && query.error.message.length > 0
                ? query.error.message
                : query.error === null
                  ? null
                  : t('roles.toast.matrixFailed'),
        refresh: () => void query.refetch(),
    }
}
