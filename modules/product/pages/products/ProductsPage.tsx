/**
 * 商品管理页：列表筛选浏览商品，进入页面内编辑态维护基础信息、规格 SKU 与分类属性。
 * 复用约定：数据与操作回调由 useProducts 提供，表格、编辑容器与卡片为页面私有布局组件；图片经媒体选择器选择。
 * 关键约束：页面级错误合并为单一 pageMessage 经 AppMessage 展示；编辑保存成功自动返回列表并刷新。
 */
'use client'

import { useMediaPicker } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Skeleton } from '@components/ui/skeleton'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { useProducts } from './hook/useProducts'
import { ProductEditor } from './layout/ProductEditor'
import { ProductsTable } from './layout/ProductsTable'
import type { ReactElement } from 'react'

export default function ProductsPage(): ReactElement {
    const {
        list,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
        keyword,
        setKeyword,
        categoryFilter,
        setCategoryFilter,
        brandFilter,
        setBrandFilter,
        statusFilter,
        setStatusFilter,
        resetFilters,
        categoryOptions,
        brands,
        detail,
        isDetailLoading,
        categoryAttributes,
        attributes,
        skuTemplates,
        aftersaleTemplates,
        initialAftersaleTemplateId,
        isAftersaleLoading,
        isSaving,
        isMutating,
        actionError,
        clearActionError,
        reportError,
        handleSave,
        handleDelete,
        handleToggleStatus,
        handleClone,
        handleSaveSkuTemplate,
        editorTarget,
        editingId,
        isEditorOpen,
        openCreate,
        openEdit,
        closeEditor,
        handleCategoryChange,
    } = useProducts()
    const { requestImage, dialog } = useMediaPicker()
    const pageMessage = error ?? actionError
    const isEditorReady = editorTarget === 'new' || (detail !== null && !isDetailLoading && !isAftersaleLoading)

    const handleOpenCreate = (): void => {
        clearActionError()
        openCreate()
    }

    const handleOpenEdit = (id: number): void => {
        clearActionError()
        openEdit(id)
    }

    const handleCloseEditor = (): void => {
        clearActionError()
        closeEditor()
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{isEditorOpen ? (editingId === null ? '新建商品' : '编辑商品') : '商品管理'}</AppTitle>
                <AppAction>
                    {isEditorOpen ? (
                        <Button variant="outline" onClick={handleCloseEditor}>
                            返回列表
                        </Button>
                    ) : (
                        <Button onClick={handleOpenCreate}>新建商品</Button>
                    )}
                </AppAction>
                <AppDescription>
                    {isEditorOpen ? '维护商品基础信息、规格 SKU 与分类属性' : '管理 SPU 商品及 SKU 规格'}
                </AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                {isEditorOpen ? (
                    isEditorReady ? (
                        <ProductEditor
                            key={editorTarget === 'new' ? 'new' : `edit-${String(editorTarget)}`}
                            editingId={editingId}
                            detail={detail}
                            categoryOptions={categoryOptions}
                            brands={brands}
                            categoryAttributes={categoryAttributes}
                            attributes={attributes}
                            isSubmitting={isSaving}
                            onPickImage={requestImage}
                            onSubmit={handleSave}
                            onValidationError={reportError}
                            onCategoryChange={handleCategoryChange}
                            onCancel={handleCloseEditor}
                            initialAftersaleTemplateId={initialAftersaleTemplateId}
                            skuTemplates={skuTemplates}
                            aftersaleTemplates={aftersaleTemplates}
                            onSaveSkuTemplate={(name, specs) => handleSaveSkuTemplate({ name, specs })}
                        />
                    ) : isDetailLoading ? (
                        <Skeleton className="h-64 w-full" />
                    ) : (
                        <p className="text-sm text-muted-foreground">商品详情加载失败，请返回列表重试。</p>
                    )
                ) : (
                    <>
                        <ProductsTable
                            rows={list}
                            isLoading={isLoading}
                            isMutating={isMutating}
                            keyword={keyword}
                            categoryFilter={categoryFilter}
                            brandFilter={brandFilter}
                            statusFilter={statusFilter}
                            categoryOptions={categoryOptions}
                            brands={brands}
                            onKeywordChange={setKeyword}
                            onCategoryFilterChange={setCategoryFilter}
                            onBrandFilterChange={setBrandFilter}
                            onStatusFilterChange={setStatusFilter}
                            onResetFilters={resetFilters}
                            onEdit={handleOpenEdit}
                            onClone={handleClone}
                            onToggleStatus={handleToggleStatus}
                            onDelete={handleDelete}
                        />
                        <PaginationBar
                            page={page}
                            totalPages={totalPages}
                            isDisabled={isLoading}
                            onPageChange={setPage}
                        />
                    </>
                )}
                {dialog}
            </AppContent>
        </AppPage>
    )
}
