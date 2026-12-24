/**
 * 内容新增/编辑弹窗：按内容类型的 supports 渲染标题、标识、摘要与富文本正文。
 * 复用约定：由 ContentPage 注入表单状态与回调，图片选择经 requestImage 由媒体选择器提供。
 * 关键约束：提交前校验由 useContentMutations 处理；提交期间禁用保存按钮防重入。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Textarea } from '@components/ui/textarea'
import type { PostSupport } from '@packages/contracts'
import { RichTextEditor, type RichTextEditorLabels } from './RichTextEditor'
import type { ContentFormData } from '../Content.types'
import type { Dispatch, ReactElement, SetStateAction, SubmitEvent } from 'react'

interface ContentEditorDialogProps {
    isOpen: boolean
    isEdit: boolean
    isPending: boolean
    formData: ContentFormData
    supports: readonly PostSupport[]
    labels: RichTextEditorLabels
    requestImage: () => Promise<string | null>
    onOpenChange: (open: boolean) => void
    onFormDataChange: Dispatch<SetStateAction<ContentFormData>>
    onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
    onCancel: () => void
}

export function ContentEditorDialog({
    isOpen,
    isEdit,
    isPending,
    formData,
    supports,
    labels,
    requestImage,
    onOpenChange,
    onFormDataChange,
    onSubmit,
    onCancel,
}: ContentEditorDialogProps): ReactElement {
    const { t } = useTranslation()
    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader><DialogTitle>{isEdit ? t('common.edit') : t('common.create')}</DialogTitle></DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={onSubmit}>
                    <Input
                        value={formData.title}
                        onChange={(event) => onFormDataChange((prev) => ({ ...prev, title: event.target.value }))}
                        placeholder={t('content.label.title')}
                        required
                    />
                    <Input
                        value={formData.slug}
                        onChange={(event) => onFormDataChange((prev) => ({ ...prev, slug: event.target.value }))}
                        placeholder={t('content.label.slug')}
                        required
                    />
                    {supports.includes('excerpt') && (
                        <Textarea
                            value={formData.excerpt}
                            onChange={(event) => onFormDataChange((prev) => ({ ...prev, excerpt: event.target.value }))}
                            placeholder={t('content.label.excerpt')}
                        />
                    )}
                    {supports.includes('editor') && (
                        <RichTextEditor
                            value={formData.content}
                            onChange={(content) => onFormDataChange((prev) => ({ ...prev, content }))}
                            onRequestImage={requestImage}
                            labels={labels}
                        />
                    )}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onCancel}>{t('common.cancel')}</Button>
                        <Button type="submit" disabled={isPending}>{t('common.save')}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
