/**
 * 媒体库页面组装层：连接 useMedia 与页面私有布局子组件。
 * 复用约定：数据与操作回调由组合器统一提供，图片浏览参数经公共 useImageProcess 转换后透传。
 * 关键约束：组件命名为 MediaPage 并默认导出以适配 lazy()；入口不写请求与业务类型。
 */
'use client'

import { useImageProcess, useTranslation } from '@apps/hooks'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { useMedia } from './hook/useMedia'
import { MediaActionBar } from './layout/MediaActionBar'
import { MediaDeleteConfirm } from './layout/MediaDeleteConfirm'
import { MediaGrid } from './layout/MediaGrid'
import { MediaRelationsDialog } from './layout/MediaRelationsDialog'
import { MediaRenameDialog } from './layout/MediaRenameDialog'
import type { ReactElement } from 'react'

export default function MediaPage(): ReactElement {
    const { t } = useTranslation()
    const { apply: applyImageProcess } = useImageProcess()
    const {
        list,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
        mimeFilter,
        setMimeFilter,
        isOpen,
        formData,
        setFormData,
        setDeleteTarget,
        isDeleteOpen,
        closeDelete,
        openEdit,
        close,
        handleUpload,
        handleSubmit,
        handleDelete,
        isPending,
        isDeleting,
        isUploading,
        relationRefs,
        isRelationsOpen,
        relationsError,
        handleOpenRelations,
        closeRelations,
    } = useMedia()

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('media.title')}</AppTitle>
                <AppDescription>{t('media.description')}</AppDescription>
            </AppHeader>
            {error !== null && <AppMessage title={error} variant="destructive" />}
            <AppContent>
                <MediaActionBar
                    mimeFilter={mimeFilter}
                    onFilterChange={setMimeFilter}
                    onUpload={handleUpload}
                    isUploading={isUploading}
                    page={page}
                    totalPages={totalPages}
                    onPageChange={setPage}
                />
                <MediaGrid
                    list={list}
                    isLoading={isLoading}
                    applyImageProcess={applyImageProcess}
                    onShowRelations={handleOpenRelations}
                    onEdit={openEdit}
                    onDelete={setDeleteTarget}
                />
                <MediaRelationsDialog
                    isOpen={isRelationsOpen}
                    relationRefs={relationRefs}
                    error={relationsError}
                    onClose={closeRelations}
                />
                <MediaRenameDialog
                    isOpen={isOpen}
                    formData={formData}
                    onFormDataChange={setFormData}
                    isPending={isPending}
                    onSubmit={handleSubmit}
                    onClose={close}
                />
                <MediaDeleteConfirm
                    isOpen={isDeleteOpen}
                    isDeleting={isDeleting}
                    onConfirm={handleDelete}
                    onClose={closeDelete}
                />
            </AppContent>
        </AppPage>
    )
}
