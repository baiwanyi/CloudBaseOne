/**
 * 用户管理内置页：按关键词分页检索用户，支持资料编辑、角色分配与账户删除。
 * 复用约定：数据经 useUsers 获取，页面壳由 AppPage 提供，删除确认复用 AlertDialog。
 * 关键约束：仅展示后端白名单 DTO；当前登录账号禁止自删，最后一个管理员受服务端保护。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { getUserInfo } from '@apps/cloudbase/session'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { AlertDialog } from '@packages/components/AlertDialog'
import type { AdminUserItem, AdminUserUpdateInput } from '@packages/contracts'
import { useUsers } from './hook/useUsers'
import { UserEditDialog } from './layout/UserEditDialog'

function formatTime(value: number): string {
    return value > 0 ? new Date(value).toLocaleString('zh-CN') : '-'
}

export default function UsersPage(): ReactElement {
    const { t } = useTranslation()
    const {
        page, setPage, keyword, setKeyword, list, total, roles,
        isLoading, error, canAssignRole, refresh, updateUser, deleteUser, assignRole,
    } = useUsers()
    const currentUid = getUserInfo()?.uid
    const [editing, setEditing] = useState<AdminUserItem | null>(null)
    const [deleteTarget, setDeleteTarget] = useState<AdminUserItem | null>(null)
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

    const handleSave = (input: AdminUserUpdateInput): void => {
        void runAction(async () => {
            await updateUser(input)
            setEditing(null)
        })
    }

    const handleAssignRole = (uid: string, role: string): void => {
        void runAction(async () => {
            await assignRole(uid, role)
            setEditing(null)
        })
    }

    const totalPages = Math.max(1, Math.ceil(total / 20))
    const pageMessage = error ?? actionError

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('users.title')}</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={refresh}>{t('common.refresh')}</Button>
                </AppAction>
                <AppDescription>{t('users.description')}</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <Card>
                    <CardHeader>
                        <Input
                            aria-label={t('users.searchPlaceholder')}
                            placeholder={t('users.searchPlaceholder')}
                            value={keyword}
                            onChange={(event) => setKeyword(event.target.value)}
                            className="w-72"
                        />
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>{t('users.label.nickname')}</TableHead>
                                    <TableHead>{t('users.label.uid')}</TableHead>
                                    <TableHead>{t('users.label.email')}</TableHead>
                                    <TableHead>{t('users.label.phone')}</TableHead>
                                    <TableHead>{t('users.label.role')}</TableHead>
                                    <TableHead>{t('users.label.createdAt')}</TableHead>
                                    <TableHead>{t('users.label.actions')}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {isLoading && (
                                    <TableRow>
                                        <TableCell colSpan={7} className="text-center text-muted-foreground">加载中…</TableCell>
                                    </TableRow>
                                )}
                                {!isLoading && list.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={7} className="text-center text-muted-foreground">{t('users.empty')}</TableCell>
                                    </TableRow>
                                )}
                                {!isLoading && list.map((row) => (
                                    <TableRow key={row.uid}>
                                        <TableCell>{row.nickname || '-'}</TableCell>
                                        <TableCell className="font-mono text-xs">{row.uid.slice(0, 12)}</TableCell>
                                        <TableCell>{row.email || '-'}</TableCell>
                                        <TableCell>{row.phone || '-'}</TableCell>
                                        <TableCell className="font-mono text-xs">{row.role ?? 'user'}</TableCell>
                                        <TableCell>{formatTime(row.createdAt)}</TableCell>
                                        <TableCell>
                                            <div className="flex gap-2">
                                                <Button variant="outline" size="sm" onClick={() => setEditing(row)}>
                                                    {t('common.edit')}
                                                </Button>
                                                <Button
                                                    variant="destructive"
                                                    size="sm"
                                                    disabled={row.uid === currentUid}
                                                    onClick={() => setDeleteTarget(row)}
                                                >
                                                    {t('common.delete')}
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>

                        <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">共 {total} 条，第 {page} / {totalPages} 页</span>
                            <div className="flex gap-2">
                                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                                    {t('common.previous')}
                                </Button>
                                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                                    {t('common.next')}
                                </Button>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </AppContent>

            <UserEditDialog
                key={editing?.uid ?? 'closed'}
                open={editing !== null}
                user={editing}
                roles={roles}
                canAssignRole={canAssignRole}
                currentUid={currentUid}
                isSubmitting={isSubmitting}
                onSave={handleSave}
                onAssignRole={handleAssignRole}
                onClose={() => setEditing(null)}
            />

            <AlertDialog
                open={deleteTarget !== null}
                title={t('users.deleteTitle')}
                description={t('users.deleteConfirm')}
                confirmLabel={t('common.delete')}
                isDestructive
                onOpenChange={(isOpen) => {
                    if (!isOpen) setDeleteTarget(null)
                }}
                onConfirm={async () => {
                    if (deleteTarget === null) return
                    const uid = deleteTarget.uid
                    setDeleteTarget(null)
                    await runAction(() => deleteUser(uid))
                }}
            />
        </AppPage>
    )
}
