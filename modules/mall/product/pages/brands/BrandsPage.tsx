/**
 * 品牌管理页：以会话鉴权方式分页查看、搜索、新增、编辑、启停与删除品牌。
 * 复用约定：数据与操作回调由 useBrands 提供，表格与弹窗为页面私有布局组件；图片经 useMediaPicker 选择。
 * 关键约束：页面级错误统一经 AppMessage 展示；写操作需 product:update 权限并由后端校验。
 */
'use client'

import { useMediaPicker } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { useBrands } from './hook/useBrands'
import { BrandsEditorDialog } from './layout/BrandsEditorDialog'
import { BrandsTable } from './layout/BrandsTable'
import type { ReactElement } from 'react'

export default function BrandsPage(): ReactElement {
    const {
        list,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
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
        isDeleting,
        actionError,
    } = useBrands()
    const { requestImage, dialog } = useMediaPicker()
    const pageMessage = error ?? actionError

    const handlePickImage = async (): Promise<void> => {
        const url = await requestImage()
        if (url !== null) updateForm({ image: url })
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>品牌管理</AppTitle>
                <AppAction>
                    <Button onClick={openCreate}>新建品牌</Button>
                </AppAction>
                <AppDescription>管理商品的品牌信息</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <BrandsTable
                    rows={list}
                    isLoading={isLoading}
                    isMutating={isDeleting || isPending}
                    keyword={keyword}
                    onKeywordChange={setKeyword}
                    onEdit={openEdit}
                    onToggleStatus={handleToggleStatus}
                    onDelete={handleDelete}
                />
                <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={setPage} />
                <BrandsEditorDialog
                    open={isOpen}
                    editing={editingItem}
                    formData={formData}
                    isSubmitting={isPending}
                    onFormChange={updateForm}
                    onPickImage={() => void handlePickImage()}
                    onSubmit={handleSubmit}
                    onClose={close}
                />
                {dialog}
            </AppContent>
        </AppPage>
    )
}
