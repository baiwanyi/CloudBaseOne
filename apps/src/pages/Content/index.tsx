/**
 * 内容管理页：查看、新建、编辑、发布与删除文章/页面。
 * 复用约定：数据经 useContentAdmin 管理，页面壳由 AppPage 提供，交互控件取自 shadcn。
 * 关键约束：仅展示契约白名单字段；写操作经后端会话鉴权与权限码校验，租户由服务端注入。
 */
'use client'

import { useCallback, useMemo, useRef, useState, type FormEvent, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppContent, AppDescription, AppHeader, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@components/ui/alert-dialog'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Textarea } from '@components/ui/textarea'
import type { AdminPostItem, ContentUpsertInput, MediaItem, PostType } from '@packages/contracts'
import { MediaPickerDialog } from './components/MediaPickerDialog'
import { RichTextEditor, type RichTextEditorLabels } from './components/RichTextEditor'
import { useContentAdmin } from './hook/useContentAdmin'

interface EditorState {
    readonly id: number | null
    readonly postType: PostType
    readonly slug: string
    readonly title: string
    readonly content: string
    readonly excerpt: string
}

const EMPTY_EDITOR: EditorState = { id: null, postType: 'post', slug: '', title: '', content: '', excerpt: '' }

export default function ContentPage(): ReactElement {
    const [postType, setPostType] = useState<PostType>('post')
    const { items, isLoading, error, refresh, upsert, remove, publish, getDetail } = useContentAdmin(postType)
    const { t } = useTranslation()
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
    const [editor, setEditor] = useState<EditorState | null>(null)
    const [deletingId, setDeletingId] = useState<number | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [isMediaPickerOpen, setMediaPickerOpen] = useState(false)
    const imageResolver = useRef<((url: string | null) => void) | null>(null)

    const requestImage = useCallback((): Promise<string | null> => new Promise((resolve) => {
        imageResolver.current = resolve
        setMediaPickerOpen(true)
    }), [])

    const handleMediaPickerOpenChange = (open: boolean): void => {
        if (!open) {
            imageResolver.current?.(null)
            imageResolver.current = null
        }
        setMediaPickerOpen(open)
    }

    const handleMediaSelect = (item: MediaItem): void => {
        imageResolver.current?.(item.url)
        imageResolver.current = null
        setMediaPickerOpen(false)
    }

    const openCreate = (): void => {
        setActionError(null)
        setEditor({ ...EMPTY_EDITOR, postType })
    }

    const openEdit = async (item: AdminPostItem): Promise<void> => {
        setActionError(null)
        const detail = await getDetail(item.id)
        setEditor(detail === null ? null : {
            id: detail.id,
            postType,
            slug: detail.slug,
            title: detail.title,
            content: detail.content,
            excerpt: detail.excerpt,
        })
    }

    const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault()
        if (editor === null) return
        setActionError(null)
        const input: ContentUpsertInput = {
            ...(editor.id === null ? {} : { id: editor.id }),
            postType: editor.postType,
            slug: editor.slug,
            title: editor.title,
            content: editor.content,
            excerpt: editor.excerpt,
            status: 'draft',
            visibility: 'public',
        }
        const result = await upsert(input)
        if (!result.ok) {
            setActionError(result.error)
            return
        }
        setEditor(null)
        refresh()
    }

    const handlePublish = async (item: AdminPostItem): Promise<void> => {
        setActionError(null)
        const target = item.status === 'published' ? 'draft' : 'published'
        const result = await publish(item.id, target)
        if (!result.ok) setActionError(result.error)
        else refresh()
    }

    const handleDelete = async (): Promise<void> => {
        if (deletingId === null) return
        setActionError(null)
        const result = await remove(deletingId)
        if (!result.ok) setActionError(result.error)
        else refresh()
        setDeletingId(null)
    }

    const handleTypeChange = (value: string | null): void => {
        if (value === null) return
        setPostType(value === 'page' ? 'page' : 'post')
        refresh()
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('content.title')}</AppTitle>
                <AppDescription>{t('content.description')}</AppDescription>
            </AppHeader>
            <AppContent>
                {error && <p className="mb-4 text-sm text-destructive">{error}</p>}
                {actionError && <p className="mb-4 text-sm text-destructive">{actionError}</p>}
                <div className="mb-4 flex items-center justify-between">
                    <Select value={postType} onValueChange={handleTypeChange}>
                        <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="post">{t('content.type.post')}</SelectItem>
                            <SelectItem value="page">{t('content.type.page')}</SelectItem>
                        </SelectContent>
                    </Select>
                    <Button onClick={openCreate}>{t('common.create')}</Button>
                </div>
                <Card>
                    <CardHeader><CardTitle>{t('content.title')}</CardTitle></CardHeader>
                    <CardContent>
                        {isLoading ? (
                            <div className="space-y-2">
                                <Skeleton className="h-8 w-full" />
                                <Skeleton className="h-8 w-full" />
                            </div>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>{t('content.label.title')}</TableHead>
                                        <TableHead>{t('content.label.slug')}</TableHead>
                                        <TableHead>{t('common.status')}</TableHead>
                                        <TableHead>{t('common.operation')}</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {items.map((item) => (
                                        <TableRow key={item.id}>
                                            <TableCell>{item.title}</TableCell>
                                            <TableCell className="font-mono text-sm">{item.slug}</TableCell>
                                            <TableCell>{item.status === 'published' ? t('content.status.published') : t('content.status.draft')}</TableCell>
                                            <TableCell>
                                                <div className="flex gap-2">
                                                    <Button variant="outline" size="sm" onClick={() => void openEdit(item)}>{t('common.edit')}</Button>
                                                    <Button variant="outline" size="sm" onClick={() => void handlePublish(item)}>
                                                        {item.status === 'published' ? t('content.action.unpublish') : t('content.action.publish')}
                                                    </Button>
                                                    <Button variant="destructive" size="sm" onClick={() => setDeletingId(item.id)}>{t('common.delete')}</Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </CardContent>
                </Card>

                <Dialog open={editor !== null} onOpenChange={(open) => { if (!open) setEditor(null) }}>
                    <DialogContent>
                        <DialogHeader><DialogTitle>{editor?.id === null ? t('common.create') : t('common.edit')}</DialogTitle></DialogHeader>
                        <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)}>
                            <Input
                                value={editor?.title ?? ''}
                                onChange={(event) => setEditor((prev) => prev === null ? prev : { ...prev, title: event.target.value })}
                                placeholder={t('content.label.title')}
                                required
                            />
                            <Input
                                value={editor?.slug ?? ''}
                                onChange={(event) => setEditor((prev) => prev === null ? prev : { ...prev, slug: event.target.value })}
                                placeholder={t('content.label.slug')}
                                required
                            />
                            <Textarea
                                value={editor?.excerpt ?? ''}
                                onChange={(event) => setEditor((prev) => prev === null ? prev : { ...prev, excerpt: event.target.value })}
                                placeholder={t('content.label.excerpt')}
                            />
                            <RichTextEditor
                                value={editor?.content ?? ''}
                                onChange={(content) => setEditor((prev) => prev === null ? prev : { ...prev, content })}
                                onRequestImage={requestImage}
                                labels={editorLabels}
                            />
                            <DialogFooter>
                                <Button type="button" variant="outline" onClick={() => setEditor(null)}>{t('common.cancel')}</Button>
                                <Button type="submit">{t('common.save')}</Button>
                            </DialogFooter>
                        </form>
                    </DialogContent>
                </Dialog>

                <MediaPickerDialog
                    open={isMediaPickerOpen}
                    onOpenChange={handleMediaPickerOpenChange}
                    onSelect={handleMediaSelect}
                />

                <AlertDialog open={deletingId !== null} onOpenChange={(open) => { if (!open) setDeletingId(null) }}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>{t('common.delete')}</AlertDialogTitle>
                            <AlertDialogDescription>{t('content.deleteConfirm')}</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                            <AlertDialogAction onClick={() => void handleDelete()}>{t('common.confirm')}</AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </AppContent>
        </AppPage>
    )
}
