/**
 * 媒体库页面组装层：连接 useMedia 与页面私有布局子组件。
 * 复用约定：数据与操作回调由组合器统一提供，图片浏览参数经公共 useImageProcess 转换后透传。
 * 关键约束：组件命名为 MediaPage 并默认导出以适配 lazy()；入口不写请求与业务类型。
 */
'use client'

import { useRef, type ChangeEvent, type ReactElement } from 'react'
import { useImageProcess, useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { ALLOWED_IMAGE_MIMES } from '@packages/contracts'
import { useMedia } from './hook/useMedia'
import { MediaActionBar } from './layout/MediaActionBar'
import { MediaDeleteConfirm } from './layout/MediaDeleteConfirm'
import { MediaGrid } from './layout/MediaGrid'
import { MediaRelationsDialog } from './layout/MediaRelationsDialog'
import { MediaRenameDialog } from './layout/MediaRenameDialog'

export default function MediaPage(): ReactElement {
    const { t } = useTranslation()
    const { apply: applyImageProcess } = useImageProcess()
    const fileInput = useRef<HTMLInputElement | null>(null)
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

    const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
        const file = event.target.files?.[0]
        if (file !== undefined) handleUpload(file)
        event.target.value = ''
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('media.title')}</AppTitle>
                <AppAction>
                    <Input
                        ref={fileInput}
                        type="file"
                        accept={ALLOWED_IMAGE_MIMES.join(',')}
                        className="hidden"
                        onChange={handleFileChange}
                    />
                    <Button disabled={isUploading} onClick={() => fileInput.current?.click()}>
                        {isUploading ? t('media.uploading') : t('media.action.upload')}
                    </Button>
                </AppAction>
                <AppDescription>{t('media.description')}</AppDescription>
                <MediaActionBar
                    mimeFilter={mimeFilter}
                    onFilterChange={setMimeFilter}
                    page={page}
                    totalPages={totalPages}
                    onPageChange={setPage}
                />
            </AppHeader>
            {error !== null && <AppMessage title={error} variant="destructive" />}
            <AppContent>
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
