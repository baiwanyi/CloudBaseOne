/**
 * 用户列表表格：按关键词检索结果渲染用户资料、角色、创建时间与编辑/删除操作，并含分页。
 * 复用约定：由 UsersPage 注入列表、分页与操作回调，文案经 useTranslation 获取，时间格式化复用 Users.types。
 * 关键约束：仅展示后端白名单 DTO；当前登录账号禁止自删。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Card, CardContent, CardHeader } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Button } from '@packages/components/Button'
import type { AdminUserItem } from '@packages/contracts'
import { formatUserTime } from '../Users.types'

interface UsersTableProps {
    keyword: string
    onKeywordChange: (value: string) => void
    list: readonly AdminUserItem[]
    total: number
    page: number
    totalPages: number
    isLoading: boolean
    currentUid: string | undefined
    onPageChange: (page: number) => void
    onEdit: (item: AdminUserItem) => void
    onRequestDelete: (item: AdminUserItem) => void
}

export const UsersTable = ({
    keyword,
    onKeywordChange,
    list,
    total,
    page,
    totalPages,
    isLoading,
    currentUid,
    onPageChange,
    onEdit,
    onRequestDelete,
}: UsersTableProps): ReactElement => {
    const { t } = useTranslation()

    return (
        <Card>
            <CardHeader>
                <Input
                    aria-label={t('users.searchPlaceholder')}
                    placeholder={t('users.searchPlaceholder')}
                    value={keyword}
                    onChange={(event) => onKeywordChange(event.target.value)}
                    className="w-72"
                />
            </CardHeader>
            <CardContent className="space-y-4">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t('users.label.nickname')}</TableHead>
                            <TableHead>{t('users.label.uid')}</TableHead>
                            <TableHead>{t('users.label.role')}</TableHead>
                            <TableHead>{t('users.label.createdAt')}</TableHead>
                            <TableHead>{t('users.label.actions')}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {isLoading && (
                            <TableRow>
                                <TableCell colSpan={5} className="text-center text-muted-foreground">
                                    加载中…
                                </TableCell>
                            </TableRow>
                        )}
                        {!isLoading && list.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={5} className="text-center text-muted-foreground">
                                    {t('users.empty')}
                                </TableCell>
                            </TableRow>
                        )}
                        {!isLoading &&
                            list.map((row) => (
                                <TableRow key={row.uid}>
                                    <TableCell>{row.nickname || '-'}</TableCell>
                                    <TableCell className="font-mono text-xs">{row.uid.slice(0, 12)}</TableCell>
                                    <TableCell className="font-mono text-xs">{row.role ?? '-'}</TableCell>
                                    <TableCell>{formatUserTime(row.createdAt)}</TableCell>
                                    <TableCell>
                                        <div className="flex gap-2">
                                            <Button variant="outline" size="sm" onClick={() => onEdit(row)}>
                                                {t('common.edit')}
                                            </Button>
                                            <Button
                                                variant="destructive"
                                                size="sm"
                                                disabled={row.uid === currentUid}
                                                onClick={() => onRequestDelete(row)}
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
                    <span className="text-muted-foreground">
                        共 {total} 条，第 {page} / {totalPages} 页
                    </span>
                    <div className="flex gap-2">
                        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
                            {t('common.previous')}
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={page >= totalPages}
                            onClick={() => onPageChange(page + 1)}
                        >
                            {t('common.next')}
                        </Button>
                    </div>
                </div>
            </CardContent>
        </Card>
    )
}
