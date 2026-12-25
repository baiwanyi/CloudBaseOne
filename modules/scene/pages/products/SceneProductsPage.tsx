/**
 * 场景商品定价页：维护场景值分销的独立定价、推荐位与独立库存。
 * 复用约定：数据与操作回调由 useSceneProducts 提供，表格与弹窗为页面私有布局组件。
 * 关键约束：页面级错误统一经 AppMessage 展示；写操作需 scene:update 权限。
 */
'use client'

import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { useSceneProducts } from './hook/useSceneProducts'
import { SceneProductDialog } from './layout/SceneProductDialog'
import { SceneProductsTable } from './layout/SceneProductsTable'
import type { ReactElement } from 'react'

export default function SceneProductsPage(): ReactElement {
    const {
        sceneProducts,
        products,
        sceneId,
        setSceneId,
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
    } = useSceneProducts()
    const pageMessage = error ?? actionError

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>场景商品定价</AppTitle>
                <AppAction>
                    <Button
                        onClick={() => {
                            clearActionError()
                            openCreate()
                        }}
                    >
                        新增场景商品
                    </Button>
                </AppAction>
                <AppDescription>配置场景专属价格、推荐位与独立库存</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <SceneProductsTable
                    rows={sceneProducts}
                    isLoading={isLoading}
                    isMutating={isPending}
                    sceneId={sceneId}
                    onSceneIdChange={setSceneId}
                    onEdit={openEdit}
                    onDelete={handleDelete}
                />
                <SceneProductDialog
                    open={isOpen}
                    editing={editingItem}
                    formData={formData}
                    products={products}
                    isSubmitting={isPending}
                    onFormChange={updateForm}
                    onSubmit={handleSubmit}
                    onClose={close}
                />
            </AppContent>
        </AppPage>
    )
}
