/**
 * 静态站点列表面板：作为内容管理页的「静态站点」页签，展示站点列表并提供创建与删除操作。
 * 复用约定：数据与操作回调由 useSites 统一提供，表格与弹窗为本模块私有布局组件；不重复包裹 AppPage。
 * 关键约束：页面入口不写请求与业务类型；错误信息经 AppMessage 展示。
 */
'use client'

import { AppMessage } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { useSites } from './hook/useSites'
import { SiteCreateDialog } from './layout/SiteCreateDialog'
import { SiteDeleteDialog } from './layout/SiteDeleteDialog'
import { SiteTable } from './layout/SiteTable'
import type { ReactElement } from 'react'

export const SiteListPanel = (): ReactElement => {
    const {
        sites, isLoading, error, isCreateOpen, formData, deleteTarget, deleteSlug,
        isPending, actionError, openCreate, closeCreate, updateForm, handleCreate,
        openDelete, closeDelete, setDeleteSlug, handleDelete, clearActionError,
    } = useSites()
    const pageMessage = error ?? actionError

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">通过模板渲染生成 HTML 站点，经云存储桶与独立域名发布</p>
                <Button onClick={() => { clearActionError(); openCreate() }}>新建站点</Button>
            </div>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <SiteTable rows={sites} isLoading={isLoading} isMutating={isPending} onDelete={openDelete} />
            <SiteCreateDialog open={isCreateOpen} formData={formData} isSubmitting={isPending}
                onFormChange={updateForm} onSubmit={handleCreate} onClose={closeCreate} />
            <SiteDeleteDialog target={deleteTarget} confirmSlug={deleteSlug} isSubmitting={isPending}
                onConfirmSlugChange={setDeleteSlug} onConfirm={handleDelete} onClose={closeDelete} />
        </div>
    )
}
