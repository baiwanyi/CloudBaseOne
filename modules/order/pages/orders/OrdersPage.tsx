/**
 * 订单管理页：查看订单列表与详情，执行状态机流转、发货与导出，联动库存扣减/回滚与佣金记录。
 * 复用约定：数据与操作回调由 useOrders 提供，表格、详情与新建弹窗为页面私有布局组件。
 * 关键约束：页面级查询与操作错误合并为单一 pageMessage 经 AppMessage 展示；导出按当前筛选并写入服务端审计。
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
        channelFilter,
        setChannelFilter,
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
        handleShip,
        handleExport,
        isCreating,
        isTransitioning,
        isShipping,
        isExporting,
        actionError,
        clearActionError,
    } = useOrders()
    const pageMessage = error ?? actionError
    const handleOpenCreate = (): void => {
        clearActionError()
        openCreate()
    }
    const handleExportOrders = (): void => {
        clearActionError()
        handleExport({
            ...(keyword.trim().length > 0 ? { keyword: keyword.trim() } : {}),
            ...(statusFilter !== undefined ? { status: statusFilter } : {}),
            ...(channelFilter !== undefined ? { channel: channelFilter } : {}),
            ...(agentFilter !== null ? { agentId: agentFilter } : {}),
            ...(sceneFilter !== null ? { sceneId: sceneFilter } : {}),
        })
    }
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>订单管理</AppTitle>
                <AppAction>
                    <Button variant="outline" disabled={isLoading || isExporting} onClick={handleExportOrders}>
                        {isExporting ? '导出中...' : '导出'}
                    </Button>
                    <Button onClick={handleOpenCreate}>新建订单</Button>
                </AppAction>
                <AppDescription>管理订单状态流转、发货与导出，联动商品库存与代理商佣金</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <OrdersTable
                    rows={orders}
                    isLoading={isLoading}
                    isMutating={isTransitioning || isShipping}
                    keyword={keyword}
                    statusFilter={statusFilter}
                    channelFilter={channelFilter}
                    agentFilter={agentFilter}
                    sceneFilter={sceneFilter}
                    onKeywordChange={setKeyword}
                    onStatusFilterChange={setStatusFilter}
                    onChannelFilterChange={setChannelFilter}
                    onAgentFilterChange={setAgentFilter}
                    onSceneFilterChange={setSceneFilter}
                    onViewDetail={setSelectedOrderId}
                    onTransition={handleTransition}
                    onShip={handleShip}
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
