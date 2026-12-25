/**
 * 对账差异页：查看支付对账差异与租户支付接入掩码配置。
 * 复用约定：数据与分页回调由 useReconciliation 提供，表格为页面私有布局组件。
 * 关键约束：页面级查询错误经 AppMessage 展示；本页只读，不展示完整卡号或密钥。
 */
'use client'

import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { useReconciliation } from './hook/useReconciliation'
import { ReconciliationTable } from './layout/ReconciliationTable'
import type { ReactElement } from 'react'

export default function ReconciliationPage(): ReactElement {
    const { items, config, isLoading, error, page, setPage, totalPages } = useReconciliation()
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>对账差异</AppTitle>
                <AppDescription>查看支付对账差异与支付接入配置（仅掩码字段）</AppDescription>
            </AppHeader>
            {error !== null && <AppMessage title={error} variant="destructive" />}
            <AppContent>
                <ReconciliationTable
                    rows={items}
                    config={config}
                    isLoading={isLoading}
                    page={page}
                    totalPages={totalPages}
                    onPageChange={setPage}
                />
            </AppContent>
        </AppPage>
    )
}
