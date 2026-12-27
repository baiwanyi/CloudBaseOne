/**
 * 商品编辑视图：承载新建与编辑共用的查询、媒体选择与表单提交，退出后导航回列表。
 * 复用约定：数据与操作回调由 useProducts 驱动，表单容器复用 products/layout/ProductEditor。
 * 关键约束：编辑目标由路由页传入，详情按 publicId 查询、写操作按内部数字 id 校验；保存或取消统一返回 /products。
 */
'use client'

import { useNavigate } from 'react-router'
import { useMediaPicker } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Skeleton } from '@components/ui/skeleton'
import { ProductEditor } from './ProductEditor'
import type { ProductRouteTarget } from '../hook/useProducts'
import type { ReactElement } from 'react'
import { useProducts } from '../hook/useProducts'

export interface ProductEditorViewProps {
    /** 'create' 新建，string 编辑指定商品 publicId（UUID） */
    readonly routeTarget: Exclude<ProductRouteTarget, null>
}

export function ProductEditorView({ routeTarget }: ProductEditorViewProps): ReactElement {
    const navigate = useNavigate()
    const {
        detail,
        isDetailLoading,
        categoryOptions,
        brands,
        categoryAttributes,
        attributes,
        skuTemplates,
        aftersaleTemplates,
        isAftersaleLoading,
        initialAftersaleTemplateId,
        isSaving,
        actionError,
        clearActionError,
        reportError,
        handleSave,
        handleSaveSkuTemplate,
        editorTarget,
        closeEditor,
        handleCategoryChange,
    } = useProducts({
        routeTarget,
        onEditorClose: () => navigate('/products'),
    })
    const { requestImage, dialog } = useMediaPicker()
    const isEditorReady = editorTarget === 'new' || (detail !== null && !isDetailLoading && !isAftersaleLoading)

    const handleCancel = (): void => {
        clearActionError()
        closeEditor()
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{editorTarget === 'new' ? '新建商品' : '编辑商品'}</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={handleCancel}>
                        返回列表
                    </Button>
                </AppAction>
                <AppDescription>维护商品基础信息、规格 SKU 与分类属性</AppDescription>
            </AppHeader>
            {actionError !== null && <AppMessage title={actionError} variant="destructive" />}
            <AppContent>
                {isEditorReady ? (
                    <ProductEditor
                        key={editorTarget === 'new' ? 'new' : `edit-${String(editorTarget)}`}
                        detail={detail}
                        categoryOptions={categoryOptions}
                        brands={brands}
                        categoryAttributes={categoryAttributes}
                        attributes={attributes}
                        isSubmitting={isSaving}
                        onPickImage={requestImage}
                        onSubmit={handleSave}
                        onValidationError={reportError}
                        onCategoryChange={handleCategoryChange}
                        onCancel={handleCancel}
                        initialAftersaleTemplateId={initialAftersaleTemplateId}
                        skuTemplates={skuTemplates}
                        aftersaleTemplates={aftersaleTemplates}
                        onSaveSkuTemplate={(name, specs) => handleSaveSkuTemplate({ name, specs })}
                    />
                ) : isDetailLoading ? (
                    <Skeleton className="h-64 w-full" />
                ) : (
                    <p className="text-sm text-muted-foreground">商品详情加载失败，请返回列表重试。</p>
                )}
                {dialog}
            </AppContent>
        </AppPage>
    )
}
