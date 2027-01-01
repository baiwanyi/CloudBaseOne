/**
 * 分类与标签管理页入口：按路由区分分类法查看、新建、编辑与删除内容术语，并支持名称与创建时间升降序排序。
 * 复用约定：数据与操作由 useTerms 组合器按固定分类法统一提供，页面私有表格、排序菜单与弹窗置于 layout/；
 * 分类法判定经 utils/route 的 resolveTermTaxonomy，标题与描述文案由模块级映射表集中维护，编辑弹窗的缩略图选图经 useMediaPicker 提供；
 * 缩略图显示尺寸取 useThumbnailSizes 按当前分类法对应的公开配置。
 * 关键约束：页面级读取与操作错误合并为 pageMessage，经 AppMessage 展示；组件不直接请求。
 */
'use client'

import { useLocation } from 'react-router'
import { useCloseHandler, useMediaPicker, useThumbnailSizes, useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@packages/components/Button'
import { DataTableAction, DataTableTitle } from '@packages/components/DataTable'
import { TERM_LIST_SORTS, type TermListSort } from '@packages/contracts'
import { useTerms } from './hook/useTerms'
import { SortMenu, type SortMenuConfig } from './layout/SortMenu'
import { TermDeleteConfirm } from './layout/TermDeleteConfirm'
import { TermEditorDialog } from './layout/TermEditorDialog'
import { TermsTable } from './layout/TermsTable'
import { resolveTermTaxonomy } from './utils/route'
import type { TermTaxonomy } from './Content.types'
import type { ReactElement } from 'react'

interface TermsPageCopy {
    readonly titleKey: string
    readonly descriptionKey: string
    readonly listTitleKey: string
}

const TERMS_PAGE_COPY: Readonly<Record<TermTaxonomy, TermsPageCopy>> = {
    category: {
        titleKey: 'terms.title',
        descriptionKey: 'terms.category.description',
        listTitleKey: 'terms.list.category',
    },
    tag: {
        titleKey: 'terms.tag.title',
        descriptionKey: 'terms.tag.description',
        listTitleKey: 'terms.list.tag',
    },
}

const TERM_SORT_CONFIG: SortMenuConfig<TermListSort> = {
    options: TERM_LIST_SORTS,
    labels: {
        name_asc: 'terms.sort.nameAsc',
        name_desc: 'terms.sort.nameDesc',
        time_asc: 'terms.sort.timeAsc',
        time_desc: 'terms.sort.timeDesc',
    },
}

export default function TermsPage(): ReactElement {
    const { pathname } = useLocation()
    const taxonomy = resolveTermTaxonomy(pathname)
    const {
        items,
        sort,
        setSort,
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
    const { requestImage, dialog } = useMediaPicker()
    const thumbnailSizes = useThumbnailSizes()
    const pageMessage = error || actionError
    const { titleKey, descriptionKey, listTitleKey } = TERMS_PAGE_COPY[taxonomy]

    const handleEditorOpenChange = useCloseHandler(close)
    const handleDeleteOpenChange = useCloseHandler(() => setDeleteTarget(null))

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
                <TermsTable items={items} isLoading={isLoading} onEdit={openEdit} onDelete={setDeleteTarget}>
                    <DataTableTitle>{t(listTitleKey)}</DataTableTitle>
                    <DataTableAction>
                        <SortMenu sort={sort} config={TERM_SORT_CONFIG} onSortChange={setSort} />
                    </DataTableAction>
                </TermsTable>
                <TermEditorDialog
                    isOpen={isOpen}
                    isEdit={editingItem !== null}
                    isPending={isPending}
                    formData={formData}
                    onOpenChange={handleEditorOpenChange}
                    onFormDataChange={setFormData}
                    onRequestImage={requestImage}
                    thumbnailSize={thumbnailSizes[taxonomy]}
                    onSubmit={handleSubmit}
                />
                <TermDeleteConfirm
                    target={deleteTarget}
                    isDeleting={isDeleting}
                    onOpenChange={handleDeleteOpenChange}
                    onConfirm={handleDelete}
                />
            </AppContent>
            {dialog}
        </AppPage>
    )
}
