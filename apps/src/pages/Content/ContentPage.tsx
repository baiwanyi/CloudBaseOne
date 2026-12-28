/**
 * 内容列表页：按路由区分内置文章/页面与通用自定义类型，展示对应类型的内容列表并跳转独立编辑页。
 * 复用约定：数据与操作由 useContent 组合器统一提供，表格与删除确认置于 layout/；自定义类型经 /content/type/:postType 进入。
 * 关键约束：页面级读取与操作错误合并为 pageMessage，经 AppMessage 展示；编辑与新建统一走 /content/post/{publicId}?postType=...。
 */
'use client'

import { useCallback } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import type { AdminPostItem, PostType } from '@packages/contracts'
import { POST_TYPE_LIST_PATH } from '@packages/register/post-types'
import { useContent } from './hook/useContent'
import { CREATE_POST_PUBLIC_ID } from './hook/usePostEditor'
import { ContentDeleteConfirm } from './layout/ContentDeleteConfirm'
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
        deleteTarget,
        setDeleteTarget,
        handlePublish,
        handleDelete,
        isDeleting,
    } = useContent(postType)
    const { t } = useTranslation()
    const navigate = useNavigate()
    const pageMessage = error || actionError
    const typeLabel = postTypes.find((item) => item.key === postType)?.labels.singular
        ?? t('content.type.post')

    const handleCreate = useCallback((): void => {
        navigate(`/content/post/${CREATE_POST_PUBLIC_ID}?postType=${postType}`)
    }, [navigate, postType])
    const handleEdit = useCallback((item: AdminPostItem): void => {
        navigate(`/content/post/${encodeURIComponent(item.publicId)}?postType=${postType}`)
    }, [navigate, postType])
    const handleDeleteOpenChange = useCallback((open: boolean): void => {
        if (!open) setDeleteTarget(null)
    }, [setDeleteTarget])
    const handlePrevPage = useCallback((): void => {
        setPage(page - 1)
    }, [page, setPage])
    const handleNextPage = useCallback((): void => {
        setPage(page + 1)
    }, [page, setPage])

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{typeLabel}</AppTitle>
                <AppAction>
                    <Button onClick={handleCreate}>{t('common.create')}</Button>
                </AppAction>
                <AppDescription>{t('content.description')}</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <Card>
                    <CardHeader><CardTitle>{typeLabel}</CardTitle></CardHeader>
                    <CardContent>
                        <ContentTable
                            list={list}
                            isLoading={isLoading}
                            onEdit={handleEdit}
                            onPublish={handlePublish}
                            onDelete={setDeleteTarget}
                        />
                        <div className="mt-4 flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">第 {page} / {totalPages} 页</span>
                            <div className="flex gap-2">
                                <Button variant="outline" size="sm" disabled={page <= 1} onClick={handlePrevPage}>上一页</Button>
                                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={handleNextPage}>下一页</Button>
                            </div>
                        </div>
                    </CardContent>
                </Card>
                <ContentDeleteConfirm
                    target={deleteTarget}
                    isDeleting={isDeleting}
                    onOpenChange={handleDeleteOpenChange}
                    onConfirm={handleDelete}
                />
            </AppContent>
        </AppPage>
    )
}
