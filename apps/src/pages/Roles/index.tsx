/**
 * 角色权限内置页：维护角色、分配权限码并展示权限字典。
 * 复用约定：数据经 useRoles 获取，页面壳由 AppPage 提供，弹窗与确认框复用 @packages/components。
 * 关键约束：内置角色不可删除，admin 角色权限由权限字典全量决定且不可覆盖；删除有用户绑定的角色会被服务端拒绝。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { AlertDialog } from '@packages/components/AlertDialog'
import type { RoleCreateInput, RoleItem, RolePermissionsInput, RoleUpdateInput } from '@packages/contracts'
import { useRoles } from './hook/useRoles'
import { RoleEditDialog } from './layout/RoleEditDialog'
import { RolePermissionsDialog } from './layout/RolePermissionsDialog'

const BUILTIN_ROLES: ReadonlySet<string> = new Set(['admin', 'user'])

export default function RolesPage(): ReactElement {
    const { t } = useTranslation()
    const {
        list, permissions, isLoading, error, refresh,
        createRole, updateRole, deleteRole, assignPermissions,
    } = useRoles()
    const [isEditorOpen, setIsEditorOpen] = useState(false)
    const [editing, setEditing] = useState<RoleItem | null>(null)
    const [permissionRole, setPermissionRole] = useState<RoleItem | null>(null)
    const [deleteTarget, setDeleteTarget] = useState<RoleItem | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [isSubmitting, setIsSubmitting] = useState(false)

    const runAction = async (operation: () => Promise<void>): Promise<void> => {
        setActionError(null)
        setIsSubmitting(true)
        try {
            await operation()
        } catch {
            setActionError('操作失败，请检查权限或稍后重试')
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleOpenCreate = (): void => {
        setEditing(null)
        setIsEditorOpen(true)
    }

    const handleOpenEdit = (role: RoleItem): void => {
        setEditing(role)
        setIsEditorOpen(true)
    }

    const handleCreate = (input: RoleCreateInput): void => {
        void runAction(async () => {
            await createRole(input)
            setIsEditorOpen(false)
        })
    }

    const handleUpdate = (input: RoleUpdateInput): void => {
        void runAction(async () => {
            await updateRole(input)
            setIsEditorOpen(false)
        })
    }

    const handleAssign = (input: RolePermissionsInput): void => {
        void runAction(async () => {
            await assignPermissions(input)
            setPermissionRole(null)
        })
    }

    const pageMessage = error ?? actionError

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('roles.title')}</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={refresh}>{t('common.refresh')}</Button>
                    <Button onClick={handleOpenCreate}>{t('roles.create')}</Button>
                </AppAction>
                <AppDescription>{t('roles.description')}</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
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
                                    <TableHead>{t('roles.label.description')}</TableHead>
                                    <TableHead>{t('roles.label.permissions')}</TableHead>
                                    <TableHead>{t('roles.label.users')}</TableHead>
                                    <TableHead>{t('roles.label.actions')}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {isLoading && (
                                    <TableRow>
                                        <TableCell colSpan={6} className="text-center text-muted-foreground">加载中…</TableCell>
                                    </TableRow>
                                )}
                                {!isLoading && list.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={6} className="text-center text-muted-foreground">{t('roles.empty')}</TableCell>
                                    </TableRow>
                                )}
                                {!isLoading && list.map((role) => (
                                    <TableRow key={role.key}>
                                        <TableCell>{role.name || role.key}</TableCell>
                                        <TableCell className="font-mono text-xs">{role.key}</TableCell>
                                        <TableCell className="max-w-48 truncate">{role.description || '-'}</TableCell>
                                        <TableCell>{role.permissions.length}</TableCell>
                                        <TableCell>{role.userCount}</TableCell>
                                        <TableCell>
                                            <div className="flex gap-2">
                                                <Button variant="outline" size="sm" onClick={() => handleOpenEdit(role)}>
                                                    {t('common.edit')}
                                                </Button>
                                                <Button variant="outline" size="sm" onClick={() => setPermissionRole(role)}>
                                                    {t('roles.assignTitle')}
                                                </Button>
                                                <Button
                                                    variant="destructive"
                                                    size="sm"
                                                    disabled={BUILTIN_ROLES.has(role.key) || role.userCount > 0}
                                                    onClick={() => setDeleteTarget(role)}
                                                >
                                                    {t('common.delete')}
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
            </AppContent>

            <RoleEditDialog
                key={editing?.key ?? 'create'}
                open={isEditorOpen}
                editing={editing}
                isSubmitting={isSubmitting}
                onCreate={handleCreate}
                onUpdate={handleUpdate}
                onClose={() => setIsEditorOpen(false)}
            />

            <RolePermissionsDialog
                key={permissionRole?.key ?? 'closed'}
                open={permissionRole !== null}
                role={permissionRole}
                permissions={permissions}
                isSubmitting={isSubmitting}
                onAssign={handleAssign}
                onClose={() => setPermissionRole(null)}
            />

            <AlertDialog
                open={deleteTarget !== null}
                title={t('roles.deleteTitle')}
                description={t('roles.deleteConfirm')}
                confirmLabel={t('common.delete')}
                isDestructive
                onOpenChange={(isOpen) => {
                    if (!isOpen) setDeleteTarget(null)
                }}
                onConfirm={async () => {
                    if (deleteTarget === null) return
                    const key = deleteTarget.key
                    setDeleteTarget(null)
                    await runAction(() => deleteRole(key))
                }}
            />
        </AppPage>
    )
}
