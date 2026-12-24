/**
 * 内容管理页组装层：按已注册内容类型查看、新建、编辑、发布与删除内容。
 * 复用约定：数据与操作由 useContent 组合器统一提供，表格与弹窗置于 layout/。
 * 关键约束：页面级读取与操作错误合并为 pageMessage，经 AppMessage 展示；入口不写请求与业务类型。
 */
'use client'

import { useCallback, useMemo } from 'react'
import { useMediaPicker, useTranslation } from '@apps/hooks'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { AdminPostItem } from '@packages/contracts'
import { useContent } from './hook/useContent'
import { ContentDeleteConfirm } from './layout/ContentDeleteConfirm'
import { ContentEditorDialog } from './layout/ContentEditorDialog'
import { ContentTable } from './layout/ContentTable'
import type { RichTextEditorLabels } from './layout/RichTextEditor'
import type { ReactElement } from 'react'

export default function ContentPage(): ReactElement {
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
        handlePublish,
        handleDelete,
        isPending,
        isDeleting,
    } = useContent()
    const { t } = useTranslation()
    const { requestImage, dialog } = useMediaPicker()
    const pageMessage = error || actionError
    const supports = postTypes.find((item) => item.key === postType)?.supports ?? []
    const editorLabels = useMemo<RichTextEditorLabels>(() => ({
        bold: t('content.editor.bold'),
        italic: t('content.editor.italic'),
        heading: t('content.editor.heading'),
        bulletList: t('content.editor.bulletList'),
        orderedList: t('content.editor.orderedList'),
        quote: t('content.editor.quote'),
        link: t('content.editor.link'),
        image: t('content.editor.image'),
        undo: t('content.editor.undo'),
        redo: t('content.editor.redo'),
        linkPrompt: t('content.editor.linkPrompt'),
        imagePrompt: t('content.editor.imagePrompt'),
    }), [t])

    const handleTypeChange = useCallback((value: string | null): void => {
        const next = postTypes.find((item) => item.key === value)
        if (next !== undefined) setPostType(next.key)
    }, [postTypes, setPostType])
    const handleCreate = useCallback((): void => {
        openCreate(postType)
    }, [openCreate, postType])
    const handleEdit = useCallback((item: AdminPostItem): void => {
        void openEdit(item)
    }, [openEdit])
    const handleEditorOpenChange = useCallback((open: boolean): void => {
        if (!open) close()
    }, [close])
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

                <ContentEditorDialog
                    isOpen={isOpen}
                    isEdit={editingItem !== null}
                    isPending={isPending}
                    formData={formData}
                    supports={supports}
                    labels={editorLabels}
                    requestImage={requestImage}
                    onOpenChange={handleEditorOpenChange}
                    onFormDataChange={setFormData}
                    onSubmit={handleSubmit}
                    onCancel={close}
                />
                {dialog}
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
