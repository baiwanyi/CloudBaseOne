/**
 * 商品管理列表页：按关键词与分类、品牌、状态筛选浏览商品并维护上下架与删除。
 * 复用约定：数据与操作回调由 useProducts 提供，表格与分页条为页面私有布局组件；新建与编辑经独立路由打开。
 * 关键约束：页面级错误合并为单一 pageMessage 经 AppMessage 展示；列表路由由元数据覆盖为 /products。
 */
'use client'

import { useNavigate } from 'react-router'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { useProducts } from './hook/useProducts'
import { ProductsTable } from './layout/ProductsTable'
import type { ReactElement } from 'react'

export default function ProductsPage(): ReactElement {
    const navigate = useNavigate()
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
        isMutating,
        actionError,
        clearActionError,
        handleDelete,
        handleToggleStatus,
        handleClone,
    } = useProducts()
    const pageMessage = error ?? actionError

    const handleOpenCreate = (): void => {
        clearActionError()
        navigate('/product/item/create')
    }

    const handleOpenEdit = (publicId: string): void => {
        clearActionError()
        navigate(`/product/item/${publicId}`)
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>商品管理</AppTitle>
                <AppAction>
                    <Button onClick={handleOpenCreate}>新建商品</Button>
                </AppAction>
                <AppDescription>管理 SPU 商品及 SKU 规格</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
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
            </AppContent>
        </AppPage>
    )
}
