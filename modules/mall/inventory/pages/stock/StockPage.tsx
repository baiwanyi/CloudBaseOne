/**
 * 库存管理页：分页查看库存，执行入库、盘点调整与预估可售查询。
 * 复用约定：数据与写操作由 useStock 提供，表格与弹窗为页面私有布局组件。
 * 关键约束：页面级查询与操作错误合并为单一 pageMessage 展示；入库与盘点需 stock:update 权限。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { useStock } from './hook/useStock'
import { StockAdjustDialog } from './layout/StockAdjustDialog'
import { StockInboundDialog } from './layout/StockInboundDialog'
import { StockTable } from './layout/StockTable'

export default function StockPage(): ReactElement {
    const {
        items,
        skuOptions,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
        keyword,
        setKeyword,
        isLowStockOnly,
        setLowStockOnly,
        inboundForm,
        adjustForm,
        updateInboundForm,
        updateAdjustForm,
        handleInbound,
        handleAdjust,
        handleEstimate,
        isSaving,
        actionError,
        clearActionError,
    } = useStock()
    const [isInboundOpen, setIsInboundOpen] = useState(false)
    const [isAdjustOpen, setIsAdjustOpen] = useState(false)
    const pageMessage = error ?? actionError
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>库存管理</AppTitle>
                <AppAction>
                    <Button
                        variant="outline"
                        onClick={() => {
                            clearActionError()
                            setIsAdjustOpen(true)
                        }}
                    >
                        盘点调整
                    </Button>
                    <Button
                        onClick={() => {
                            clearActionError()
                            setIsInboundOpen(true)
                        }}
                    >
                        入库
                    </Button>
                </AppAction>
                <AppDescription>按 SKU 与门店查看库存、入库成本、预警阈值与预估可售</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <StockTable
                    rows={items}
                    isLoading={isLoading}
                    keyword={keyword}
                    isLowStockOnly={isLowStockOnly}
                    onKeywordChange={setKeyword}
                    onLowStockChange={setLowStockOnly}
                    onEstimate={handleEstimate}
                />
                <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={setPage} />
                <StockInboundDialog
                    open={isInboundOpen}
                    skuOptions={skuOptions}
                    form={inboundForm}
                    isSubmitting={isSaving}
                    onFormChange={updateInboundForm}
                    onSubmit={handleInbound}
                    onClose={() => setIsInboundOpen(false)}
                />
                <StockAdjustDialog
                    open={isAdjustOpen}
                    skuOptions={skuOptions}
                    form={adjustForm}
                    isSubmitting={isSaving}
                    onFormChange={updateAdjustForm}
                    onSubmit={handleAdjust}
                    onClose={() => setIsAdjustOpen(false)}
                />
            </AppContent>
        </AppPage>
    )
}
