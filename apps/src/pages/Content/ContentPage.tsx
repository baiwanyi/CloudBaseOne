/**
 * 内容列表页：按路由区分内置文章/页面与通用自定义类型，展示对应类型的内容列表并跳转独立编辑页。
 * 复用约定：数据与操作由 useContent 组合器统一提供，表格、筛选菜单、排序菜单与弹窗置于 layout/；
 * 自定义类型经 /type/:postType 进入，类型判定经 utils/route 的 resolveContentPostType，编辑页地址经 buildPostEditorPath 构建；
 * 标题搜索与分类筛选由 ContentFilterMenu 承载，分类目录取 useTermsQuery；预览经 usePostPreview 读取详情并由 ContentPreviewDialog 展示。
 * 关键约束：页面级读取与操作错误合并为 pageMessage，经 AppMessage 展示；编辑与新建统一走 /post/{publicId}?postType=...；
 * 筛选条件由 useContentQuery 持有并参与服务端查询，切换筛选或排序自动回到第一页。
 */
'use client'

import { useCallback, useMemo } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { useCloseHandler, useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { buildPostEditorPath } from '@apps/utils'
import { Button } from '@packages/components/Button'
import { DataTableAction, DataTableTitle } from '@packages/components/DataTable'
import { CONTENT_LIST_SORTS, type AdminPostItem, type ContentListSort, type PostType } from '@packages/contracts'
import { useContent } from './hook/useContent'
import { CREATE_POST_PUBLIC_ID } from './hook/usePostEditor'
import { usePostPreview } from './hook/usePostPreview'
import { useTermsQuery } from './hook/useTermsQuery'
import { ContentDeleteConfirm } from './layout/ContentDeleteConfirm'
import { ContentFilterMenu } from './layout/ContentFilterMenu'
import { ContentPreviewDialog } from './layout/ContentPreviewDialog'
import { ContentTable } from './layout/ContentTable'
import { SortMenu, type SortMenuConfig } from './layout/SortMenu'
import { resolveContentPostType } from './utils/route'
import type { ReactElement } from 'react'

const CONTENT_SORT_CONFIG: SortMenuConfig<ContentListSort> = {
    options: CONTENT_LIST_SORTS,
    labels: {
        title_asc: 'content.sort.titleAsc',
        title_desc: 'content.sort.titleDesc',
        time_asc: 'content.sort.timeAsc',
        time_desc: 'content.sort.timeDesc',
    },
}

export default function ContentPage(): ReactElement {
    const { pathname } = useLocation()
    const params = useParams<{ postType?: string }>()
    const postType: PostType = resolveContentPostType(pathname, params.postType)
    const {
        list,
        postTypes,
        page,
        setPage,
        totalPages,
        isLoading,
        error,
        actionError,
        keyword,
        categoryId,
        sort,
        setKeyword,
        setCategoryId,
        setSort,
        deleteTarget,
        setDeleteTarget,
        handlePublish,
        handleDelete,
        isDeleting,
    } = useContent(postType)
    const { t } = useTranslation()
    const navigate = useNavigate()
    const preview = usePostPreview(postType)
    const categories = useTermsQuery('category')
    const pageMessage = error || actionError || categories.error
    const typeLabel = postTypes.find((item) => item.key === postType)?.labels.singular ?? t('content.type.post')
    const categoryOptions = useMemo(
        () => [
            { value: '', label: t('content.filter.allCategories') },
            ...categories.items.map((item) => ({ value: String(item.id), label: item.name })),
        ],
        [categories.items, t],
    )

    const handleCreate = useCallback((): void => {
        navigate(buildPostEditorPath(CREATE_POST_PUBLIC_ID, postType))
    }, [navigate, postType])
    const handleEdit = useCallback(
        (item: AdminPostItem): void => {
            navigate(buildPostEditorPath(item.publicId, postType))
        },
        [navigate, postType],
    )
    const handleDeleteOpenChange = useCloseHandler(() => setDeleteTarget(null))

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{typeLabel}</AppTitle>
                <AppAction>
                    <Button onClick={handleCreate}>{t('common.create')}</Button>
                </AppAction>
                <AppDescription>{t('content.description')}</AppDescription>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
                <ContentFilterMenu
                    keyword={keyword}
                    categoryId={categoryId}
                    categoryOptions={categoryOptions}
                    onKeywordChange={setKeyword}
                    onCategoryChange={setCategoryId}
                />
            </AppHeader>
            <AppContent>
                <ContentTable
                    list={list}
                    isLoading={isLoading}
                    page={page}
                    totalPages={totalPages}
                    onPageChange={setPage}
                    previewingId={preview.previewingId}
                    onPreview={preview.openPreview}
                    onEdit={handleEdit}
                    onPublish={handlePublish}
                    onDelete={setDeleteTarget}
                >
                    <DataTableTitle>{t('content.list.title', { type: typeLabel })}</DataTableTitle>
                    <DataTableAction>
                        <SortMenu sort={sort} config={CONTENT_SORT_CONFIG} onSortChange={setSort} />
                    </DataTableAction>
                </ContentTable>
                <ContentDeleteConfirm
                    target={deleteTarget}
                    isDeleting={isDeleting}
                    onOpenChange={handleDeleteOpenChange}
                    onConfirm={handleDelete}
                />
                <ContentPreviewDialog preview={preview.preview} onClose={preview.closePreview} />
            </AppContent>
        </AppPage>
    )
}
