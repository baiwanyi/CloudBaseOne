/**
 * 静态站点列表面板：展示站点列表并提供创建与删除弹窗。
 * 复用约定：数据与操作由 SiteListPage 经 useSites 注入，表格与弹窗为本模块私有布局组件；不重复包裹 AppPage。
 * 关键约束：页面入口不写请求与业务类型；错误信息经 AppMessage 展示。
 */
'use client'

import { AppMessage } from '@apps/layouts/AppPage'
import { SiteCreateDialog } from './layout/SiteCreateDialog'
import { SiteDeleteDialog } from './layout/SiteDeleteDialog'
import { SiteTable } from './layout/SiteTable'
import type { UseSitesResult } from './hook/useSites'
import type { ReactElement } from 'react'

export const SiteListPanel = ({
    sites, isLoading, error, isCreateOpen, formData, deleteTarget, deleteSlug,
    isPending, actionError, closeCreate, updateForm, handleCreate,
    openDelete, closeDelete, setDeleteSlug, handleDelete,
}: UseSitesResult): ReactElement => {
    const pageMessage = error ?? actionError

    return (
        <div className="flex flex-col gap-4">
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <SiteTable rows={sites} isLoading={isLoading} isMutating={isPending} onDelete={openDelete} />
            <SiteCreateDialog open={isCreateOpen} formData={formData} isSubmitting={isPending}
                onFormChange={updateForm} onSubmit={handleCreate} onClose={closeCreate} />
            <SiteDeleteDialog target={deleteTarget} confirmSlug={deleteSlug} isSubmitting={isPending}
                onConfirmSlugChange={setDeleteSlug} onConfirm={handleDelete} onClose={closeDelete} />
        </div>
    )
}
