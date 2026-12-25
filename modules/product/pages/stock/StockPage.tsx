/**
 * 库存管理页：按 SKU ID 或商品编码查询库存、查看流水并执行入库与调整。
 * 复用约定：数据与操作回调由 useStock 提供，搜索栏、库存卡片、流水表与弹窗为页面私有布局组件。
 * 关键约束：页面级查询与操作错误合并为单一 pageMessage 经 AppMessage 展示；写操作需 product:update 权限。
 */
'use client'

import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import { useStock } from './hook/useStock'
import { StockAdjustDialog } from './layout/StockAdjustDialog'
import { StockInfoCard } from './layout/StockInfoCard'
import { StockLogsTable } from './layout/StockLogsTable'
import { StockSearchBar } from './layout/StockSearchBar'
import type { ReactElement } from 'react'

export default function StockPage(): ReactElement {
    const {
        lookup,
        lookupResult,
        logs,
        isLoading,
        isLogsLoading,
        error,
        page,
        setPage,
        totalPages,
        searchText,
        setSearchText,
        submitSearch,
        handleSearch,
        isAdjustOpen,
        adjustForm,
        updateAdjustForm,
        openAdjust,
        closeAdjust,
        handleSubmitAdjust,
        isAdjustPending,
        actionError,
        clearActionError,
    } = useStock()
    const pageMessage = error ?? actionError
    const skuId = lookupResult?.skuStock.id ?? null

    const handleOpenAdjust = (): void => {
        clearActionError()
        openAdjust()
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>库存管理</AppTitle>
                <AppDescription>查询 SKU 库存、入库与调整库存，查看库存流水</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <StockSearchBar
                    value={searchText}
                    isLoading={isLoading}
                    onChange={setSearchText}
                    onSearch={submitSearch}
                />
                {isLoading && <Skeleton className="h-28 w-full" />}
                {lookup !== null && !isLoading && lookupResult === null && error === null && (
                    <p className="text-sm text-muted-foreground">未找到匹配的库存记录，请检查 SKU ID 或商品编码。</p>
                )}
                {lookupResult !== null && (
                    <StockInfoCard
                        result={lookupResult}
                        onOpenAdjust={handleOpenAdjust}
                        onSelectSku={(nextSkuId) => handleSearch(String(nextSkuId))}
                    />
                )}
                {lookupResult !== null && (
                    <Card>
                        <CardHeader>
                            <CardTitle>库存流水</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <StockLogsTable
                                rows={logs}
                                isLoading={isLogsLoading}
                                page={page}
                                totalPages={totalPages}
                                onPageChange={setPage}
                            />
                        </CardContent>
                    </Card>
                )}
                <StockAdjustDialog
                    open={isAdjustOpen}
                    form={adjustForm}
                    isSubmitting={isAdjustPending}
                    onFormChange={updateAdjustForm}
                    onSubmit={() => {
                        if (skuId !== null) handleSubmitAdjust(skuId)
                    }}
                    onClose={closeAdjust}
                />
            </AppContent>
        </AppPage>
    )
}
