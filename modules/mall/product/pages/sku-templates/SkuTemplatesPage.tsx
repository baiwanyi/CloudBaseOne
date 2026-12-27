/**
 * SKU 规格模板管理页：集中维护可复用的规格组模板，供商品编辑快速套用。
 * 复用约定：数据与操作回调由 useSkuTemplates 提供，表格与弹窗为页面私有布局组件。
 * 关键约束：页面级查询与操作错误合并为单一 pageMessage 经 AppMessage 展示。
 */
'use client'

import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { useSkuTemplates } from './hook/useSkuTemplates'
import { SkuTemplateDialog } from './layout/SkuTemplateDialog'
import { SkuTemplatesTable } from './layout/SkuTemplatesTable'
import type { ReactElement } from 'react'

export default function SkuTemplatesPage(): ReactElement {
    const {
        items,
        isLoading,
        error,
        isOpen,
        editingItem,
        formData,
        updateForm,
        openCreate,
        openEdit,
        close,
        handleSubmit,
        handleDelete,
        isPending,
        actionError,
        clearActionError,
    } = useSkuTemplates()
    const pageMessage = error ?? actionError

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>SKU 规格模板</AppTitle>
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
                <AppDescription>维护商品编辑可套用的规格组合模板</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <SkuTemplatesTable
                    rows={items}
                    isLoading={isLoading}
                    isMutating={isPending}
                    onEdit={openEdit}
                    onDelete={handleDelete}
                />
                <SkuTemplateDialog
                    open={isOpen}
                    editing={editingItem}
                    formData={formData}
                    isSubmitting={isPending}
                    onFormChange={updateForm}
                    onSubmit={handleSubmit}
                    onClose={close}
                />
            </AppContent>
        </AppPage>
    )
}
