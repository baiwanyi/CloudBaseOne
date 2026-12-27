/**
 * 退款审批页：提交退款申请并执行双人分离审批。
 * 复用约定：数据与操作回调由 useRefunds 提供，表格与弹窗为页面私有布局组件。
 * 关键约束：页面级错误统一经 AppMessage 展示；写操作需 payment:update 权限。
 */
'use client'

import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { useRefunds } from './hook/useRefunds'
import { RefundApplyDialog } from './layout/RefundApplyDialog'
import { RefundsTable } from './layout/RefundsTable'
import type { ReactElement } from 'react'

export default function RefundsPage(): ReactElement {
    const {
        items,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
        statusFilter,
        setStatusFilter,
        isApplyOpen,
        form,
        updateForm,
        openApply,
        closeApply,
        handleApply,
        handleAudit,
        isPending,
        actionError,
        clearActionError,
    } = useRefunds()
    const pageMessage = error ?? actionError

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>退款审批</AppTitle>
                <AppAction>
                    <Button
                        onClick={() => {
                            clearActionError()
                            openApply()
                        }}
                    >
                        申请退款
                    </Button>
                </AppAction>
                <AppDescription>退款申请与审批双人分离，累计金额与频次由服务端校验</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <RefundsTable
                    rows={items}
                    isLoading={isLoading}
                    isMutating={isPending}
                    statusFilter={statusFilter}
                    onStatusFilterChange={setStatusFilter}
                    onAudit={handleAudit}
                />
                <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={setPage} />
                <RefundApplyDialog
                    open={isApplyOpen}
                    form={form}
                    isSubmitting={isPending}
                    onFormChange={updateForm}
                    onSubmit={handleApply}
                    onClose={closeApply}
                />
            </AppContent>
        </AppPage>
    )
}
