/**
 * 分类管理页入口：按分类法查看、新建、编辑与删除内容分类。
 * 复用约定：数据与操作由 useTerms 组合器统一提供，页面私有表格与弹窗置于 layout/。
 * 关键约束：页面级读取与操作错误合并为 pageMessage，经 AppMessage 展示；组件不直接请求。
 */
'use client'

import { useCallback } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { TERM_TAXONOMIES } from './Content.types'
import { useTerms } from './hook/useTerms'
import { TermDeleteConfirm } from './layout/TermDeleteConfirm'
import { TermEditorDialog } from './layout/TermEditorDialog'
import { TermsTable } from './layout/TermsTable'
import type { ReactElement } from 'react'

export default function TermsPage(): ReactElement {
    const {
        items,
        taxonomy,
        setTaxonomy,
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
    } = useTerms()
    const { t } = useTranslation()
    const pageMessage = error || actionError

    const handleTaxonomyChange = useCallback((value: string | null): void => {
        const next = TERM_TAXONOMIES.find((key) => key === value)
        if (next !== undefined) setTaxonomy(next)
    }, [setTaxonomy])
    const handleEditorOpenChange = useCallback((open: boolean): void => {
        if (!open) close()
    }, [close])
    const handleDeleteOpenChange = useCallback((open: boolean): void => {
        if (!open) setDeleteTarget(null)
    }, [setDeleteTarget])

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('terms.title')}</AppTitle>
                <AppDescription>{t('terms.description')}</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <div className="mb-4 flex items-center justify-between">
                    <Select value={taxonomy} onValueChange={handleTaxonomyChange}>
                        <SelectTrigger className="w-36">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {TERM_TAXONOMIES.map((key) => (
                                <SelectItem key={key} value={key}>{t(`terms.taxonomy.${key}`)}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Button onClick={openCreate}>{t('common.create')}</Button>
                </div>
                <Card>
                    <CardHeader><CardTitle>{t('terms.title')}</CardTitle></CardHeader>
                    <CardContent>
                        <TermsTable items={items} isLoading={isLoading} onEdit={openEdit} onDelete={setDeleteTarget} />
                    </CardContent>
                </Card>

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
