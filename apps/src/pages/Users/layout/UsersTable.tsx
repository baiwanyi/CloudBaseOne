/**
 * 用户列表表格：按关键词检索结果渲染用户资料、角色、创建时间与编辑/删除入口，并含分页。
 * 复用约定：由 UsersPage 注入列表、分页与操作回调，文案经 useTranslation 获取，时间格式化复用 Users.types；
 * 卡片、列渲染、加载空态与分页统一复用 @packages/components/DataTable。
 * 关键约束：仅展示后端白名单 DTO；当前登录账号禁止自删。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { CardHeader } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Button } from '@packages/components/Button'
import { DataTable } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { AdminUserItem } from '@packages/contracts'
import type { ReactElement } from 'react'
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
    const columns: Column<AdminUserItem>[] = [
        { key: 'nickname', header: t('users.label.nickname'), dataIndex: 'nickname' },
        { key: 'uid', header: t('users.label.uid'), dataIndex: 'uid', className: 'font-mono text-xs' },
        { key: 'role', header: t('users.label.role'), dataIndex: 'role', className: 'font-mono text-xs' },
        {
            key: 'createdAt',
            header: t('users.label.createdAt'),
            render: (row) => formatUserTime(row.createdAt),
        },
        {
            key: 'actions',
            header: t('users.label.actions'),
            render: (row) => (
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
            ),
        },
    ]

    return (
        <DataTable
            header={
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                    <Input
                        aria-label={t('users.searchPlaceholder')}
                        placeholder={t('users.searchPlaceholder')}
                        value={keyword}
                        onChange={(event) => onKeywordChange(event.target.value)}
                        className="w-72"
                    />
                    <span className="text-sm text-muted-foreground">共 {total} 条</span>
                </CardHeader>
            }
            columns={columns}
            data={list}
            rowKey="uid"
            isLoading={isLoading}
            page={page}
            totalPages={totalPages}
            onPageChange={onPageChange}
        />
    )
}
