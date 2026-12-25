/**
 * 内容编辑页：按不可变 publicId 新建或编辑文章，提供标题、标识、摘要与 Markdown 正文表单。
 * 复用约定：数据与提交状态由 usePostEditor 提供，插图入口复用 useMediaPicker 与 MarkdownEditorField。
 * 关键约束：publicId 为 new 时进入新建态；提交期间禁用保存按钮防重入，页面不直接访问服务层。
 */
'use client'

import { useMemo, type ReactElement } from 'react'
import { useParams } from 'react-router'
import { useMediaPicker, useTranslation } from '@apps/hooks'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { Textarea } from '@components/ui/textarea'
import { MarkdownEditorField, type MarkdownEditorLabels } from '@packages/blocks/MarkdownEditor'
import { CREATE_POST_PUBLIC_ID, usePostEditor } from './hook/usePostEditor'

export default function PostEditorPage(): ReactElement {
    const params = useParams<{ publicId: string }>()
    const publicId = params.publicId ?? CREATE_POST_PUBLIC_ID
    const { isCreate, formData, setFormData, isLoading, error, actionError, isPending, handleSubmit, handleCancel } =
        usePostEditor(publicId)
    const { t } = useTranslation()
    const { requestImage, dialog } = useMediaPicker()
    const pageMessage = error || actionError
    const editorLabels = useMemo<MarkdownEditorLabels>(
        () => ({
            image: t('content.editor.image'),
            imagePrompt: t('content.editor.imagePrompt'),
        }),
        [t],
    )

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{isCreate ? t('common.create') : t('common.edit')}</AppTitle>
                <AppDescription>{t('content.description')}</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <Card>
                    <CardHeader>
                        <CardTitle>{t('content.label.content')}</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {isLoading ? (
                            <div className="space-y-2">
                                <Skeleton className="h-9 w-full" />
                                <Skeleton className="h-9 w-full" />
                                <Skeleton className="h-96 w-full" />
                            </div>
                        ) : (
                            <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                                <div className="flex flex-col gap-2">
                                    <label htmlFor="post-title">{t('content.label.title')}</label>
                                    <Input
                                        id="post-title"
                                        value={formData.title}
                                        onChange={(event) =>
                                            setFormData((prev) => ({ ...prev, title: event.target.value }))
                                        }
                                        placeholder={t('content.label.title')}
                                        required
                                    />
                                </div>
                                <div className="flex flex-col gap-2">
                                    <label htmlFor="post-slug">{t('content.label.slug')}</label>
                                    <Input
                                        id="post-slug"
                                        value={formData.slug}
                                        onChange={(event) =>
                                            setFormData((prev) => ({ ...prev, slug: event.target.value }))
                                        }
                                        placeholder={t('content.label.slug')}
                                        required
                                    />
                                </div>
                                <div className="flex flex-col gap-2">
                                    <label htmlFor="post-excerpt">{t('content.label.excerpt')}</label>
                                    <Textarea
                                        id="post-excerpt"
                                        value={formData.excerpt}
                                        onChange={(event) =>
                                            setFormData((prev) => ({ ...prev, excerpt: event.target.value }))
                                        }
                                        placeholder={t('content.label.excerpt')}
                                    />
                                </div>
                                <MarkdownEditorField
                                    path="content/post.md"
                                    key={formData.id ?? CREATE_POST_PUBLIC_ID}
                                    value={formData.content}
                                    onChange={(content) => setFormData((prev) => ({ ...prev, content }))}
                                    onRequestImage={requestImage}
                                    labels={editorLabels}
                                />
                                <div className="flex gap-2">
                                    <Button type="button" variant="outline" onClick={handleCancel}>
                                        {t('common.cancel')}
                                    </Button>
                                    <Button type="submit" disabled={isPending}>
                                        {t('common.save')}
                                    </Button>
                                </div>
                            </form>
                        )}
                    </CardContent>
                </Card>
                {dialog}
            </AppContent>
        </AppPage>
    )
}
