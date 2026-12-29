/**
 * 角色权限矩阵表格：展示平台固定角色、角色标识与权限码标签，并含加载与空态。
 * 复用约定：由 RolesPage 注入角色列表与加载态，展示文案经 useTranslation 获取，不调用服务层。
 * 关键约束：仅作只读展示，不提供新增、删除或权限覆盖入口；服务端仍独立鉴权。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { RoleMatrixRow } from '../Roles.types'

interface RolesTableProps {
    roles: readonly RoleMatrixRow[]
    isLoading: boolean
}

export const RolesTable = ({ roles, isLoading }: RolesTableProps): ReactElement => {
    const { t } = useTranslation()

    return (
        <Card>
            <CardHeader>
                <CardTitle>{t('roles.title')}</CardTitle>
            </CardHeader>
            <CardContent>
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t('roles.label.name')}</TableHead>
                            <TableHead>{t('roles.label.key')}</TableHead>
                            <TableHead>{t('roles.label.permissions')}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {isLoading && (
                            <TableRow>
                                <TableCell colSpan={3} className="text-center text-muted-foreground">
                                    加载中…
                                </TableCell>
                            </TableRow>
                        )}
                        {!isLoading && roles.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={3} className="text-center text-muted-foreground">
                                    {t('roles.empty')}
                                </TableCell>
                            </TableRow>
                        )}
                        {!isLoading &&
                            roles.map((role) => (
                                <TableRow key={role.key}>
                                    <TableCell>{role.name || role.key}</TableCell>
                                    <TableCell className="font-mono text-xs">{role.key}</TableCell>
                                    <TableCell className="max-w-3xl">
                                        <div className="flex flex-wrap gap-1">
                                            {role.permissions.map((permission) => (
                                                <span
                                                    key={permission}
                                                    className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs"
                                                >
                                                    {permission}
                                                </span>
                                            ))}
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))}
                    </TableBody>
                </Table>
            </CardContent>
        </Card>
    )
}
