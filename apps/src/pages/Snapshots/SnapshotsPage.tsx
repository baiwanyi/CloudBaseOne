/**
 * 数据快照管理页组装层：连接 useSnapshots 与表格、弹窗子组件，支持创建、详情查看与二次确认删除。
 * 复用约定：数据与操作回调由 useSnapshots 统一提供，展示结构由 layout/ 子组件承载。
 * 关键约束：仅展示快照元数据，不提供快照文件内容下载或恢复；页面级错误合并为单一 pageMessage 由 AppMessage 承载。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@packages/components/Button'
import { useSnapshots } from './hook/useSnapshots'
import { SnapshotCreateDialog } from './layout/SnapshotCreateDialog'
import { SnapshotDeleteDialog } from './layout/SnapshotDeleteDialog'
import { SnapshotDetailDialog } from './layout/SnapshotDetailDialog'
import { SnapshotsTable } from './layout/SnapshotsTable'

export default function SnapshotsPage(): ReactElement {
    const {
        page,
        setPage,
        totalPages,
        list,
        total,
        isLoading,
        error,
        refresh,
        isOpen,
        formData,
        setFormData,
        createError,
        openCreate,
        closeCreate,
        handleSubmit,
        isPending,
        deleteTarget,
        setDeleteTarget,
        deleteError,
        handleConfirmDelete,
        closeDelete,
        isDeleting,
        isDetailOpen,
        detail,
        isDetailLoading,
        detailError,
        openDetail,
        closeDetail,
    } = useSnapshots()
    const { t } = useTranslation()
    const pageMessage = error ?? (isOpen ? null : createError) ?? (deleteTarget === null ? deleteError : null)

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('snapshots.page.title')}</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={() => void refresh()}>
                        {t('common.refresh')}
                    </Button>
                    <Button onClick={openCreate}>{t('snapshots.action.create')}</Button>
                </AppAction>
                <AppDescription>{t('snapshots.page.description')}</AppDescription>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            </AppHeader>
            <AppContent>
                <SnapshotsTable
                    list={list}
                    total={total}
                    page={page}
                    totalPages={totalPages}
                    isLoading={isLoading}
                    onPageChange={setPage}
                    onOpenDetail={openDetail}
                    onRequestDelete={setDeleteTarget}
                />
                <SnapshotCreateDialog
                    open={isOpen}
                    formData={formData}
                    onFormChange={setFormData}
                    isSubmitting={isPending}
                    error={createError}
                    onSubmit={handleSubmit}
                    onClose={closeCreate}
                />
                <SnapshotDeleteDialog
                    open={deleteTarget !== null}
                    snapshot={deleteTarget}
                    isSubmitting={isDeleting}
                    error={deleteError}
                    onConfirm={handleConfirmDelete}
                    onClose={closeDelete}
                />
                <SnapshotDetailDialog
                    open={isDetailOpen}
                    detail={detail}
                    isLoading={isDetailLoading}
                    error={detailError}
                    onClose={closeDetail}
                />
            </AppContent>
        </AppPage>
    )
}
