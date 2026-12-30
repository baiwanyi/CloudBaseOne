/**
 * 用户管理内置页组装层：连接 useUsers 与表格、编辑及删除确认子组件。
 * 复用约定：数据与操作回调由 useUsers 统一提供，展示结构由 layout/ 子组件承载。
 * 关键约束：仅展示后端白名单 DTO；当前登录账号禁止自删，最后一个管理员受服务端保护；页面级错误合并为单一 pageMessage 由 AppMessage 承载。
 */
'use client'

import { type ReactElement } from 'react'
import { getUserInfo } from '@apps/cloudbase/session'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@packages/components/Button'
import { useUsers } from './hook/useUsers'
import { UserDeleteConfirm } from './layout/UserDeleteConfirm'
import { UserEditDialog } from './layout/UserEditDialog'
import { UsersTable } from './layout/UsersTable'

export default function UsersPage(): ReactElement {
    const { t } = useTranslation()
    const {
        page,
        setPage,
        totalPages,
        keyword,
        setKeyword,
        list,
        total,
        roles,
        isLoading,
        error,
        canAssignRole,
        refresh,
        isOpen,
        editingItem,
        formData,
        setFormData,
        deleteTarget,
        setDeleteTarget,
        openEdit,
        closeEdit,
        closeDelete,
        handleSubmit,
        handleAssignRole,
        handleDelete,
        actionError,
        isPending,
    } = useUsers()
    const currentUid = getUserInfo()?.uid
    const pageMessage = error ?? actionError

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('users.title')}</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={refresh}>
                        {t('common.refresh')}
                    </Button>
                </AppAction>
                <AppDescription>{t('users.description')}</AppDescription>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            </AppHeader>
            <AppContent>
                <UsersTable
                    keyword={keyword}
                    onKeywordChange={setKeyword}
                    list={list}
                    total={total}
                    page={page}
                    totalPages={totalPages}
                    isLoading={isLoading}
                    currentUid={currentUid}
                    onPageChange={setPage}
                    onEdit={openEdit}
                    onRequestDelete={setDeleteTarget}
                />
            </AppContent>
            <UserEditDialog
                open={isOpen}
                user={editingItem}
                formData={formData}
                onFormChange={setFormData}
                roles={roles}
                canAssignRole={canAssignRole}
                currentUid={currentUid}
                isSubmitting={isPending}
                error={actionError}
                onSave={handleSubmit}
                onAssignRole={handleAssignRole}
                onClose={closeEdit}
            />
            <UserDeleteConfirm open={deleteTarget !== null} onConfirm={handleDelete} onClose={closeDelete} />
        </AppPage>
    )
}
