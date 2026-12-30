/**
 * 角色权限矩阵表格：展示平台固定角色、角色标识与权限码标签，并含加载与空态。
 * 复用约定：由 RolesPage 注入角色列表与加载态，展示文案经 useTranslation 获取；
 * 卡片、列渲染与三态展示统一复用 @packages/components/DataTable。
 * 关键约束：仅作只读展示，不提供新增、删除或权限覆盖入口；服务端仍独立鉴权。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { CardHeader, CardTitle } from '@components/ui/card'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { RoleMatrixRow } from '../Roles.types'
import type { ReactElement } from 'react'

interface RolesTableProps {
    roles: readonly RoleMatrixRow[]
    isLoading: boolean
}

export const RolesTable = ({ roles, isLoading }: RolesTableProps): ReactElement => {
    const { t } = useTranslation()
    const columns: Column<RoleMatrixRow>[] = [
        {
            key: 'name',
            header: t('roles.label.name'),
            render: (role) => role.name || role.key,
        },
        { key: 'key', header: t('roles.label.key'), dataIndex: 'key', className: 'font-mono text-xs' },
        {
            key: 'permissions',
            header: t('roles.label.permissions'),
            className: 'max-w-3xl',
            render: (role) => (
                <div className="flex flex-wrap gap-1">
                    {role.permissions.map((permission) => (
                        <span key={permission} className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                            {permission}
                        </span>
                    ))}
                </div>
            ),
        },
    ]

    return (
        <DataTable
            header={
                <CardHeader>
                    <CardTitle>{t('roles.title')}</CardTitle>
                </CardHeader>
            }
            columns={columns}
            data={roles}
            isLoading={isLoading}
            emptyText={t('roles.empty')}
        />
    )
}
