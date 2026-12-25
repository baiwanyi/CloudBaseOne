/**
 * 售后模板管理页：以 Markdown 富文本维护商品售后说明模板。
 * 复用约定：数据与操作回调由 useAftersaleTemplates 提供，图片经 useMediaPicker 选择。
 * 关键约束：页面级错误统一经 AppMessage 展示；写操作需 product:update 权限。
 */
'use client'

import { useMediaPicker } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { useAftersaleTemplates } from './hook/useAftersaleTemplates'
import { AftersaleTemplateDialog } from './layout/AftersaleTemplateDialog'
import { AftersaleTemplatesTable } from './layout/AftersaleTemplatesTable'
import type { ReactElement } from 'react'

export default function AftersaleTemplatesPage(): ReactElement {
    const {
        items,
        isLoading,
        error,
        keyword,
        setKeyword,
        isOpen,
        editingItem,
        formData,
        updateForm,
        openCreate,
        openEdit,
        close,
        handleSubmit,
        handleToggleStatus,
        handleDelete,
        isPending,
        actionError,
        clearActionError,
    } = useAftersaleTemplates()
    const { requestImage, dialog } = useMediaPicker()
    const pageMessage = error ?? actionError

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>售后模板</AppTitle>
                <AppAction>
                    <Button
                        onClick={() => {
                            clearActionError()
                            openCreate()
                        }}
                    >
                        新建模板
                    </Button>
                </AppAction>
                <AppDescription>维护商品可关联的售后说明模板（Markdown 富文本）</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <AftersaleTemplatesTable
                    rows={items}
                    isLoading={isLoading}
                    isMutating={isPending}
                    keyword={keyword}
                    onKeywordChange={setKeyword}
                    onEdit={openEdit}
                    onToggleStatus={handleToggleStatus}
                    onDelete={handleDelete}
                />
                <AftersaleTemplateDialog
                    open={isOpen}
                    editing={editingItem}
                    formData={formData}
                    isSubmitting={isPending}
                    onFormChange={updateForm}
                    onPickImage={requestImage}
                    onSubmit={handleSubmit}
                    onClose={close}
                />
                {dialog}
            </AppContent>
        </AppPage>
    )
}
