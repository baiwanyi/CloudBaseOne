/**
 * 分类管理页：查看分类树、增删改分类并维护分类属性绑定。
 * 复用约定：数据与操作回调由 useCategories 提供，子组件位于页面私有 layout/；图片经媒体选择器获取。
 * 关键约束：页面级错误合并为单一 pageMessage 经 AppMessage 展示；写操作需 product:update 权限。
 */
'use client'

import { useMediaPicker } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { useCategories } from './hook/useCategories'
import { CategoriesTable } from './layout/CategoriesTable'
import { CategoryBindingsDialog } from './layout/CategoryBindingsDialog'
import { CategoryEditorDialog } from './layout/CategoryEditorDialog'
import type { ProductCategoryItem } from '../../../../../cloudfunctions/product/product.contracts'
import type { ReactElement } from 'react'

export default function CategoriesPage(): ReactElement {
    const {
        flatRows,
        flatOptions,
        attributes,
        bindings,
        isLoading,
        isBindingsLoading,
        error,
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
        bindingForm,
        updateBindingForm,
        handleAddBinding,
        handleRemoveBinding,
        isPending,
        isDeleting,
        isBindingPending,
        actionError,
        clearActionError,
        bindingCategory,
        openBindings,
        closeBindings,
    } = useCategories()
    const { requestImage, dialog } = useMediaPicker()
    const pageMessage = error ?? actionError

    const handlePickImage = async (): Promise<void> => {
        const url = await requestImage()
        if (url !== null) updateForm({ image: url })
    }

    const handleOpenBindings = (item: ProductCategoryItem): void => {
        clearActionError()
        openBindings(item)
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>分类管理</AppTitle>
                <AppAction>
                    <Button onClick={openCreate}>新建分类</Button>
                </AppAction>
                <AppDescription>管理商品分类的树形结构及分类属性绑定</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <CategoriesTable
                    rows={flatRows}
                    isLoading={isLoading}
                    isMutating={isDeleting || isPending}
                    onEdit={openEdit}
                    onToggleStatus={handleToggleStatus}
                    onOpenBindings={handleOpenBindings}
                    onDelete={handleDelete}
                />
                <CategoryEditorDialog
                    open={isOpen}
                    editing={editingItem}
                    formData={formData}
                    flatOptions={flatOptions}
                    isSubmitting={isPending}
                    onFormChange={updateForm}
                    onPickImage={() => void handlePickImage()}
                    onSubmit={handleSubmit}
                    onClose={close}
                />
                <CategoryBindingsDialog
                    open={bindingCategory !== null}
                    category={bindingCategory}
                    bindings={bindings}
                    attributes={attributes}
                    bindingForm={bindingForm}
                    isLoading={isBindingsLoading}
                    isPending={isBindingPending}
                    onFormChange={updateBindingForm}
                    onAdd={() => {
                        if (bindingCategory !== null) handleAddBinding(bindingCategory.id)
                    }}
                    onRemove={handleRemoveBinding}
                    onClose={closeBindings}
                />
                {dialog}
            </AppContent>
        </AppPage>
    )
}
