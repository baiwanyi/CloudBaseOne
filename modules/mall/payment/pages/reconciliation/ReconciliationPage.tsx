/**
 * 对账差异页：按状态筛选支付对账差异、标记待处理差异并展示支付接入掩码配置。
 * 复用约定：数据与操作回调由 useReconciliation 提供，表格为页面私有布局组件。
 * 关键约束：页面级查询与操作错误合并展示；本页不展示完整卡号或密钥。
 */
'use client'

import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { useReconciliation } from './hook/useReconciliation'
import { ReconciliationTable } from './layout/ReconciliationTable'
import type { ReactElement } from 'react'

export default function ReconciliationPage(): ReactElement {
    const {
        items,
        config,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
        statusFilter,
        setStatusFilter,
        handleResolve,
        isResolving,
        actionError,
        clearActionError,
    } = useReconciliation()
    const pageMessage = error ?? actionError
    const handleStatusResolve = (id: number, status: 'RESOLVED' | 'IGNORED'): void => {
        clearActionError()
        handleResolve(id, status)
    }
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>对账差异</AppTitle>
                <AppDescription>按状态筛选支付对账差异，标记待处理差异并查看支付接入配置（仅掩码字段）</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <ReconciliationTable
                    rows={items}
                    config={config}
                    isLoading={isLoading}
                    isResolving={isResolving}
                    statusFilter={statusFilter}
                    page={page}
                    totalPages={totalPages}
                    onStatusFilterChange={setStatusFilter}
                    onResolve={handleStatusResolve}
                    onPageChange={setPage}
                />
            </AppContent>
        </AppPage>
    )
}
