/**
 * 价格日志查询页：按商品筛选并分页查看建议售价变更轨迹。
 * 复用约定：数据与回调由 usePriceLogs 提供，表格为页面私有布局组件。
 * 关键约束：页面级查询错误经 AppMessage 展示；本页只读。
 */
'use client'

import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { usePriceLogs } from './hook/usePriceLogs'
import { PriceLogsTable } from './layout/PriceLogsTable'
import type { ReactElement } from 'react'

export default function PriceLogsPage(): ReactElement {
    const { logs, products, productId, setProductId, isLoading, error, page, setPage, totalPages } = usePriceLogs()
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>价格日志</AppTitle>
                <AppDescription>追踪商品建议售价变更历史与操作人</AppDescription>
            </AppHeader>
            {error !== null && <AppMessage title={error} variant="destructive" />}
            <AppContent>
                <PriceLogsTable
                    rows={logs}
                    products={products}
                    productId={productId}
                    isLoading={isLoading}
                    page={page}
                    totalPages={totalPages}
                    onProductChange={setProductId}
                    onPageChange={setPage}
                />
            </AppContent>
        </AppPage>
    )
}
