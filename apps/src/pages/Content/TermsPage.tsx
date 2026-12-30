/**
 * 分类与标签管理页入口：按路由区分分类法查看、新建、编辑与删除内容术语。
 * 复用约定：数据与操作由 useTerms 组合器按固定分类法统一提供，页面私有表格与弹窗置于 layout/。
 * 关键约束：页面级读取与操作错误合并为 pageMessage，经 AppMessage 展示；组件不直接请求。
 */
'use client'

import { useCallback } from 'react'
import { useLocation } from 'react-router'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { CardHeader, CardTitle } from '@components/ui/card'
import { Button } from '@packages/components/Button'
import { useTerms } from './hook/useTerms'
import { TermDeleteConfirm } from './layout/TermDeleteConfirm'
import { TermEditorDialog } from './layout/TermEditorDialog'
import { TermsTable } from './layout/TermsTable'
import type { TermTaxonomy } from './Content.types'
import type { ReactElement } from 'react'

export default function TermsPage(): ReactElement {
    const { pathname } = useLocation()
    const taxonomy: TermTaxonomy = pathname === '/tags' ? 'tag' : 'category'
    const {
        items,
        isLoading,
        error,
        actionError,
        isOpen,
        editingItem,
        formData,
        setFormData,
        deleteTarget,
        setDeleteTarget,
        openCreate,
        openEdit,
        close,
        handleSubmit,
        handleDelete,
        isPending,
        isDeleting,
    } = useTerms(taxonomy)
    const { t } = useTranslation()
    const pageMessage = error || actionError
    const titleKey = taxonomy === 'tag' ? 'terms.tag.title' : 'terms.title'
    const descriptionKey = taxonomy === 'tag' ? 'terms.tag.description' : 'terms.category.description'

    const handleEditorOpenChange = useCallback(
        (open: boolean): void => {
            if (!open) close()
        },
        [close],
    )
    const handleDeleteOpenChange = useCallback(
        (open: boolean): void => {
            if (!open) setDeleteTarget(null)
        },
        [setDeleteTarget],
    )

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t(titleKey)}</AppTitle>
                <AppAction>
                    <Button onClick={openCreate}>{t('common.create')}</Button>
                </AppAction>
                <AppDescription>{t(descriptionKey)}</AppDescription>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            </AppHeader>
            <AppContent>
                <TermsTable
                    header={
                        <CardHeader>
                            <CardTitle>{t(titleKey)}</CardTitle>
                        </CardHeader>
                    }
                    items={items}
                    isLoading={isLoading}
                    onEdit={openEdit}
                    onDelete={setDeleteTarget}
                />

                <TermEditorDialog
                    isOpen={isOpen}
                    isEdit={editingItem !== null}
                    isPending={isPending}
                    formData={formData}
                    onOpenChange={handleEditorOpenChange}
                    onFormDataChange={setFormData}
                    onSubmit={handleSubmit}
                    onCancel={close}
                />
                <TermDeleteConfirm
                    target={deleteTarget}
                    isDeleting={isDeleting}
                    onOpenChange={handleDeleteOpenChange}
                    onConfirm={handleDelete}
                />
            </AppContent>
        </AppPage>
    )
}
