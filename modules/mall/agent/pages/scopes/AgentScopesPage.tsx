/**
 * 代理商商品范围页：维护代理商可见商品范围与佣金比例。
 * 复用约定：数据与操作回调由 useAgentScopes 提供，表格与弹窗为页面私有布局组件。
 * 关键约束：页面级错误统一经 AppMessage 展示；写操作需 agent:update 权限。
 */
'use client'

import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { useAgentScopes } from './hook/useAgentScopes'
import { AgentScopeDialog } from './layout/AgentScopeDialog'
import { AgentScopesTable } from './layout/AgentScopesTable'
import type { ReactElement } from 'react'

export default function AgentScopesPage(): ReactElement {
    const {
        scopes,
        categories,
        brands,
        agentId,
        setAgentId,
        isLoading,
        error,
        isOpen,
        editingItem,
        formData,
        updateForm,
        openCreate,
        openEdit,
        close,
        handleSubmit,
        handleDelete,
        isPending,
        actionError,
        clearActionError,
    } = useAgentScopes()
    const pageMessage = error ?? actionError

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>代理商商品范围</AppTitle>
                <AppAction>
                    <Button
                        onClick={() => {
                            clearActionError()
                            openCreate()
                        }}
                    >
                        新增代理商范围
                    </Button>
                </AppAction>
                <AppDescription>配置代理商可见商品范围与佣金比例</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <AgentScopesTable
                    rows={scopes}
                    isLoading={isLoading}
                    isMutating={isPending}
                    agentId={agentId}
                    onAgentIdChange={setAgentId}
                    onEdit={openEdit}
                    onDelete={handleDelete}
                />
                <AgentScopeDialog
                    open={isOpen}
                    editing={editingItem}
                    formData={formData}
                    categories={categories}
                    brands={brands}
                    isSubmitting={isPending}
                    onFormChange={updateForm}
                    onSubmit={handleSubmit}
                    onClose={close}
                />
            </AppContent>
        </AppPage>
    )
}
