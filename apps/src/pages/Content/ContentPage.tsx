/**
 * 内容管理页组装层：按已注册内容类型查看、发布与删除内容，并跳转独立编辑页。
 * 复用约定：数据与操作由 useContent 组合器统一提供，表格与删除确认置于 layout/。
 * 关键约束：页面级读取与操作错误合并为 pageMessage，经 AppMessage 展示；编辑与新建统一走 /content/post/{publicId}。
 */
'use client'

import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from '@apps/hooks'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { AdminPostItem } from '@packages/contracts'
import { useContent } from './hook/useContent'
import { CREATE_POST_PUBLIC_ID } from './hook/usePostEditor'
import { ContentDeleteConfirm } from './layout/ContentDeleteConfirm'
import { ContentTable } from './layout/ContentTable'
import { SiteListPanel } from './Sites/SiteListPanel'
import type { ReactElement } from 'react'

type ContentTab = 'content' | 'sites'

export default function ContentPage(): ReactElement {
    const [activeTab, setActiveTab] = useState<ContentTab>('content')
    const {
        postType,
        setPostType,
        list,
        page,
        setPage,
        totalPages,
        postTypes,
        isLoading,
        error,
        actionError,
        deleteTarget,
        setDeleteTarget,
        handlePublish,
        handleDelete,
        isDeleting,
    } = useContent()
    const { t } = useTranslation()
    const navigate = useNavigate()
    const pageMessage = error || actionError

    const handleTypeChange = useCallback((value: string | null): void => {
        const next = postTypes.find((item) => item.key === value)
        if (next !== undefined) setPostType(next.key)
    }, [postTypes, setPostType])
    const handleCreate = useCallback((): void => {
        navigate(`/content/post/${CREATE_POST_PUBLIC_ID}`)
    }, [navigate])
    const handleEdit = useCallback((item: AdminPostItem): void => {
        navigate(`/content/post/${encodeURIComponent(item.publicId)}`)
    }, [navigate])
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
                <AppTitle>{t('content.title')}</AppTitle>
                <AppDescription>{t('content.description')}</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <div className="mb-4 flex gap-2">
                    <Button type="button" size="sm" variant={activeTab === 'content' ? 'default' : 'outline'}
                        onClick={() => setActiveTab('content')}>内容管理</Button>
                    <Button type="button" size="sm" variant={activeTab === 'sites' ? 'default' : 'outline'}
                        onClick={() => setActiveTab('sites')}>静态站点</Button>
                </div>
                {activeTab === 'sites' ? <SiteListPanel /> : (
                    <>
                <div className="mb-4 flex items-center justify-between">
                    <Select value={postType} onValueChange={handleTypeChange}>
                        <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            {postTypes.map((type) => (
                                <SelectItem key={type.key} value={type.key}>{type.labels.singular}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Button onClick={handleCreate}>{t('common.create')}</Button>
                </div>
                <Card>
                    <CardHeader><CardTitle>{t('content.title')}</CardTitle></CardHeader>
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
                    </>
                )}
            </AppContent>
        </AppPage>
    )
}
