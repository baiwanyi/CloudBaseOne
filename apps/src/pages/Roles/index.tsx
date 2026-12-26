/**
 * 角色权限内置页：只读展示平台固定 6 个角色及其权限码矩阵。
 * 复用约定：数据经 useRoles 获取，页面壳由 AppPage 提供，刷新按钮复用 Button。
 * 关键约束：6 个角色为平台固定字典，禁止新增、删除或覆盖权限矩阵；前端展示仅体验，服务端仍独立鉴权。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { useRoles } from './hook/useRoles'
import type { ReactElement } from 'react'

export default function RolesPage(): ReactElement {
    const { t } = useTranslation()
    const { roles, isLoading, error, refresh } = useRoles()

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('roles.title')}</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={refresh}>{t('common.refresh')}</Button>
                </AppAction>
                <AppDescription>{t('roles.description')}</AppDescription>
            </AppHeader>
            {error !== null && <AppMessage title={error} variant="destructive" />}
            <AppContent>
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
                                        <TableCell colSpan={3} className="text-center text-muted-foreground">加载中…</TableCell>
                                    </TableRow>
                                )}
                                {!isLoading && roles.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={3} className="text-center text-muted-foreground">{t('roles.empty')}</TableCell>
                                    </TableRow>
                                )}
                                {!isLoading && roles.map((role) => (
                                    <TableRow key={role.key}>
                                        <TableCell>{role.name || role.key}</TableCell>
                                        <TableCell className="font-mono text-xs">{role.key}</TableCell>
                                        <TableCell className="max-w-3xl">
                                            <div className="flex flex-wrap gap-1">
                                                {role.permissions.map((permission) => (
                                                    <span key={permission} className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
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
            </AppContent>
        </AppPage>
    )
}
