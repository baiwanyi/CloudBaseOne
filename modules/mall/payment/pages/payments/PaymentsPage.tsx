/**
 * 支付记录页：筛选查看支付单、统一下单、查询网关状态与执行超时关单。
 * 复用约定：数据与操作回调由 usePayments 提供，表格与弹窗为页面私有布局组件。
 * 关键约束：页面级错误统一经 AppMessage 展示；写操作需 payment:update 权限。
 */
'use client'

import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { usePayments } from './hook/usePayments'
import { PaymentsTable } from './layout/PaymentsTable'
import { UnifiedOrderDialog } from './layout/UnifiedOrderDialog'
import type { ReactElement } from 'react'

export default function PaymentsPage(): ReactElement {
    const {
        items,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
        keyword,
        setKeyword,
        statusFilter,
        setStatusFilter,
        channelFilter,
        setChannelFilter,
        isUnifiedOpen,
        unifiedForm,
        updateUnifiedForm,
        openUnified,
        closeUnified,
        handleUnifiedOrder,
        handleQueryGateway,
        handleTimeoutClose,
        isPending,
        actionError,
        clearActionError,
    } = usePayments()
    const pageMessage = error ?? actionError

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>支付记录</AppTitle>
                <AppAction>
                    <Button
                        variant="outline"
                        disabled={isPending}
                        onClick={() => {
                            clearActionError()
                            handleTimeoutClose()
                        }}
                    >
                        超时关单
                    </Button>
                    <Button
                        onClick={() => {
                            clearActionError()
                            openUnified()
                        }}
                    >
                        统一下单
                    </Button>
                </AppAction>
                <AppDescription>查看支付单、服务端重算金额与网关状态</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <PaymentsTable
                    rows={items}
                    isLoading={isLoading}
                    isMutating={isPending}
                    keyword={keyword}
                    statusFilter={statusFilter}
                    channelFilter={channelFilter}
                    onKeywordChange={setKeyword}
                    onStatusFilterChange={setStatusFilter}
                    onChannelFilterChange={setChannelFilter}
                    onQueryGateway={handleQueryGateway}
                />
                <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={setPage} />
                <UnifiedOrderDialog
                    open={isUnifiedOpen}
                    form={unifiedForm}
                    isSubmitting={isPending}
                    onFormChange={updateUnifiedForm}
                    onSubmit={handleUnifiedOrder}
                    onClose={closeUnified}
                />
            </AppContent>
        </AppPage>
    )
}
