/**
 * 内容列表页：按路由区分内置文章/页面与通用自定义类型，展示对应类型的内容列表并跳转独立编辑页。
 * 复用约定：数据与操作由 useContent 组合器统一提供，表格与删除确认置于 layout/；自定义类型经 /type/:postType 进入；
 * 标题搜索取 @components/ui/input-group，分类筛选取 @packages/components/OptionSelect 与 useTermsQuery 分类目录；
 * 预览经 usePostPreview 读取详情并按激活模板渲染，弹窗由 ContentPreviewDialog 承载。
 * 关键约束：页面级读取与操作错误合并为 pageMessage，经 AppMessage 展示；编辑与新建统一走 /post/{publicId}?postType=...；
 * 筛选条件由 useContentQuery 持有并参与服务端查询，切换筛选或排序自动回到第一页；
 */
'use client'

import { IconSearch } from '@tabler/icons-react'
import { useCallback, useMemo } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { useTranslation } from '@apps/hooks'
import {
    AppAction,
    AppContent,
    AppDescription,
    AppHeader,
    AppMenu,
    AppMessage,
    AppPage,
    AppTitle,
} from '@apps/layouts/AppPage'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@components/ui/input-group'
import { Button } from '@packages/components/Button'
import { DataTableAction, DataTableTitle } from '@packages/components/DataTable'
import { OptionSelect } from '@packages/components/OptionSelect'
import type { AdminPostItem, PostType } from '@packages/contracts'
import { POST_TYPE_LIST_PATH } from '@packages/register/post-types'
import { useContent } from './hook/useContent'
import { CREATE_POST_PUBLIC_ID } from './hook/usePostEditor'
import { usePostPreview } from './hook/usePostPreview'
import { useTermsQuery } from './hook/useTermsQuery'
import { ContentDeleteConfirm } from './layout/ContentDeleteConfirm'
import { ContentPreviewDialog } from './layout/ContentPreviewDialog'
import { ContentSortMenu } from './layout/ContentSortMenu'
import { ContentTable } from './layout/ContentTable'
import type { ReactElement } from 'react'

export default function ContentPage(): ReactElement {
    const { pathname } = useLocation()
    const params = useParams<{ postType?: string }>()
    const routePostType = params.postType
    const postType: PostType =
        routePostType !== undefined && routePostType.length > 0
            ? routePostType
            : (Object.entries(POST_TYPE_LIST_PATH).find(([, path]) => path === pathname)?.[0] ?? 'post')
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
    const pageMessage = error || actionError
    const typeLabel = postTypes.find((item) => item.key === postType)?.labels.singular ?? t('content.type.post')
    const categoryOptions = useMemo(
        () => [
            { value: '', label: t('content.filter.allCategories') },
            ...categories.items.map((item) => ({ value: String(item.id), label: item.name })),
        ],
        [categories.items, t],
    )

    const handleCreate = useCallback((): void => {
        navigate(`/post/${CREATE_POST_PUBLIC_ID}?postType=${postType}`)
    }, [navigate, postType])
    const handleEdit = useCallback(
        (item: AdminPostItem): void => {
            navigate(`/post/${encodeURIComponent(item.publicId)}?postType=${postType}`)
        },
        [navigate, postType],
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
                <AppTitle>{typeLabel}</AppTitle>
                <AppAction>
                    <Button onClick={handleCreate}>{t('common.create')}</Button>
                </AppAction>
                <AppDescription>{t('content.description')}</AppDescription>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
                <AppMenu>
                    <InputGroup className="w-64 max-w-full">
                        <InputGroupAddon align="inline-start">
                            <IconSearch />
                        </InputGroupAddon>
                        <InputGroupInput
                            aria-label={t('content.filter.titleSearch')}
                            maxLength={100}
                            placeholder={t('content.filter.titleSearch')}
                            value={keyword}
                            onChange={(event) => setKeyword(event.target.value)}
                        />
                    </InputGroup>
                    <OptionSelect
                        size="sm"
                        className="w-40"
                        label={t('content.filter.category')}
                        value={categoryId === null ? '' : String(categoryId)}
                        options={categoryOptions}
                        onChange={(next) => setCategoryId(next === '' ? null : Number(next))}
                    />
                </AppMenu>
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
                        <ContentSortMenu sort={sort} onSortChange={setSort} />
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
