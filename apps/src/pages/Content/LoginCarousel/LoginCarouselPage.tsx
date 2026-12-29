/**
 * 登录轮播管理页：维护客户故事分类文章在登录页右侧的展示与排序。
 * 复用约定：文章新建与正文编辑复用文章编辑器，本页仅管理图片、链接、作者、启停与顺序；数据由 useLoginCarousel 提供。
 * 关键约束：列表由服务端按「客户故事」分类过滤；页面级错误统一由 AppMessage 展示，所有写操作刷新公开轮播缓存。
 */
'use client'

import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import type { AdminCarouselItem } from '@packages/contracts'
import { useLoginCarousel } from './hook/useLoginCarousel'
import { LoginCarouselDeleteConfirm } from './layout/LoginCarouselDeleteConfirm'
import { LoginCarouselEditorDialog } from './layout/LoginCarouselEditorDialog'
import { LoginCarouselTable } from './layout/LoginCarouselTable'
import type { ReactElement } from 'react'
import { CREATE_POST_PUBLIC_ID } from '../hook/usePostEditor'

export default function LoginCarouselPage(): ReactElement {
    const {
        items,
        isLoading,
        error,
        actionError,
        isOpen,
        formData,
        setFormData,
        deleteTarget,
        setDeleteTarget,
        openEdit,
        closeEdit,
        handleSubmit,
        handleDelete,
        handlePublish,
        handleMoveUp,
        handleMoveDown,
        isPending,
        isDeleting,
    } = useLoginCarousel()
    const navigate = useNavigate()
    const pageMessage = error ?? actionError

    const handleCreate = useCallback((): void => {
        navigate(`/content/post/${CREATE_POST_PUBLIC_ID}?postType=post`)
    }, [navigate])
    const handleEditArticle = useCallback((item: AdminCarouselItem): void => {
        navigate(`/content/post/${encodeURIComponent(item.publicId)}?postType=post`)
    }, [navigate])
    const handleEditorOpenChange = useCallback((open: boolean): void => {
        if (!open) closeEdit()
    }, [closeEdit])
    const handleDeleteOpenChange = useCallback((open: boolean): void => {
        if (!open) setDeleteTarget(null)
    }, [setDeleteTarget])

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>登录轮播</AppTitle>
                <AppAction>
                    <Button onClick={handleCreate}>新建客户故事</Button>
                </AppAction>
                <AppDescription>管理登录页右侧轮播展示。新建文章并勾选「客户故事」分类后即可在此配置配图、链接与顺序。</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <Card>
                    <CardHeader><CardTitle>客户故事</CardTitle></CardHeader>
                    <CardContent>
                        <LoginCarouselTable
                            items={items}
                            isLoading={isLoading}
                            onEdit={openEdit}
                            onEditArticle={handleEditArticle}
                            onPublish={handlePublish}
                            onDelete={setDeleteTarget}
                            onMoveUp={handleMoveUp}
                            onMoveDown={handleMoveDown}
                        />
                    </CardContent>
                </Card>
                <LoginCarouselEditorDialog
                    isOpen={isOpen}
                    isPending={isPending}
                    formData={formData}
                    onOpenChange={handleEditorOpenChange}
                    onFormDataChange={setFormData}
                    onSubmit={handleSubmit}
                    onCancel={closeEdit}
                />
                <LoginCarouselDeleteConfirm
                    target={deleteTarget}
                    isDeleting={isDeleting}
                    onOpenChange={handleDeleteOpenChange}
                    onConfirm={handleDelete}
                />
            </AppContent>
        </AppPage>
    )
}
