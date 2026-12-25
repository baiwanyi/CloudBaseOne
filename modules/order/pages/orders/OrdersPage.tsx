/**
 * 订单管理页：查看订单列表与详情，执行状态机流转并联动库存扣减/回滚与佣金记录。
 * 复用约定：数据与操作回调由 useOrders 提供，表格、详情与新建弹窗为页面私有布局组件。
 * 关键约束：页面级查询与操作错误合并为单一 pageMessage 经 AppMessage 展示。
 */
'use client'

import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { useOrders } from './hook/useOrders'
import { OrderCreateDialog } from './layout/OrderCreateDialog'
import { OrderDetailDialog } from './layout/OrderDetailDialog'
import { OrdersTable } from './layout/OrdersTable'
import type { ReactElement } from 'react'

export default function OrdersPage(): ReactElement {
    const {
        orders,
        detail,
        isLoading,
        isDetailLoading,
        error,
        page,
        setPage,
        totalPages,
        keyword,
        setKeyword,
        statusFilter,
        setStatusFilter,
        agentFilter,
        setAgentFilter,
        sceneFilter,
        setSceneFilter,
        selectedOrderId,
        setSelectedOrderId,
        isCreateOpen,
        orderForm,
        updateOrderForm,
        openCreate,
        closeCreate,
        handleCreate,
        handleTransition,
        isCreating,
        isTransitioning,
        actionError,
        clearActionError,
    } = useOrders()
    const pageMessage = error ?? actionError
    const handleOpenCreate = (): void => {
        clearActionError()
        openCreate()
    }
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>订单管理</AppTitle>
                <AppAction>
                    <Button onClick={handleOpenCreate}>新建订单</Button>
                </AppAction>
                <AppDescription>管理订单状态流转，联动商品库存与代理商佣金</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <OrdersTable
                    rows={orders}
                    isLoading={isLoading}
                    isMutating={isTransitioning}
                    keyword={keyword}
                    statusFilter={statusFilter}
                    agentFilter={agentFilter}
                    sceneFilter={sceneFilter}
                    onKeywordChange={setKeyword}
                    onStatusFilterChange={setStatusFilter}
                    onAgentFilterChange={setAgentFilter}
                    onSceneFilterChange={setSceneFilter}
                    onViewDetail={setSelectedOrderId}
                    onTransition={handleTransition}
                />
                <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={setPage} />
                <OrderDetailDialog
                    open={selectedOrderId !== null}
                    detail={detail}
                    isLoading={isDetailLoading}
                    onClose={() => setSelectedOrderId(null)}
                />
                <OrderCreateDialog
                    open={isCreateOpen}
                    form={orderForm}
                    isSubmitting={isCreating}
                    onFormChange={updateOrderForm}
                    onSubmit={handleCreate}
                    onClose={closeCreate}
                />
            </AppContent>
        </AppPage>
    )
}
