/**
 * 分类新增/编辑弹窗：填写分类名称、标识、描述与缩略图并提交表单。
 * 复用约定：表单状态与提交由 TermsPage 经 props 注入，弹窗复用 @packages/components/Dialog 的标题、默认页脚与 onConfirm，
 * 字段排布复用 @components/ui/field 的 FieldGroup、Field、FieldLabel、FieldTitle，描述输入取 @components/ui/textarea，
 * 缩略图复用公共组件 @apps/blocks/CoverImageField 并按 thumbnailSize 显示尺寸等比缩放。
 * 关键约束：描述长度受 TERM_DESCRIPTION_MAX_LENGTH 限制；提交期间确认按钮进入加载态并禁用防重入；
 * 输入校验由 useTermsMutations 统一处理；取消与关闭统一经 onOpenChange(false) 通知调用方清理状态。
 */
'use client'

import { useId } from 'react'
import { CoverImageField } from '@apps/blocks/CoverImageField'
import { useTranslation } from '@apps/hooks'
import { Field, FieldGroup, FieldLabel, FieldTitle } from '@components/ui/field'
import { Input } from '@components/ui/input'
import { Textarea } from '@components/ui/textarea'
import { Dialog } from '@packages/components/Dialog'
import { TERM_DESCRIPTION_MAX_LENGTH, type ThumbnailSizeValue } from '@packages/contracts'
import type { TermFormData } from '../Content.types'
import type { Dispatch, ReactElement, SetStateAction } from 'react'

interface TermEditorDialogProps {
    isOpen: boolean
    isEdit: boolean
    isPending: boolean
    formData: TermFormData
    thumbnailSize: ThumbnailSizeValue
    onOpenChange: (open: boolean) => void
    onFormDataChange: Dispatch<SetStateAction<TermFormData>>
    onRequestImage: () => Promise<string | null>
    onSubmit: () => void
}

export function TermEditorDialog({
    isOpen,
    isEdit,
    isPending,
    formData,
    thumbnailSize,
    onOpenChange,
    onFormDataChange,
    onRequestImage,
    onSubmit,
}: TermEditorDialogProps): ReactElement {
    const { t } = useTranslation()
    const fieldId = useId()
    const nameId = `${fieldId}-name`
    const slugId = `${fieldId}-slug`
    const descriptionId = `${fieldId}-description`

    return (
        <Dialog
            open={isOpen}
            onOpenChange={onOpenChange}
            title={isEdit ? t('common.edit') : t('common.create')}
            confirmLabel={t('common.save')}
            onConfirm={onSubmit}
            isLoading={isPending}
        >
            <FieldGroup>
                <Field>
                    <FieldLabel htmlFor={nameId}>{t('terms.label.name')}</FieldLabel>
                    <Input
                        id={nameId}
                        value={formData.name}
                        onChange={(event) => onFormDataChange((prev) => ({ ...prev, name: event.target.value }))}
                    />
                </Field>
                <Field>
                    <FieldLabel htmlFor={slugId}>{t('terms.label.slug')}</FieldLabel>
                    <Input
                        id={slugId}
                        value={formData.slug}
                        onChange={(event) => onFormDataChange((prev) => ({ ...prev, slug: event.target.value }))}
                    />
                </Field>
                <Field>
                    <FieldLabel htmlFor={descriptionId}>{t('terms.label.description')}</FieldLabel>
                    <Textarea
                        id={descriptionId}
                        value={formData.description}
                        maxLength={TERM_DESCRIPTION_MAX_LENGTH}
                        onChange={(event) => onFormDataChange((prev) => ({ ...prev, description: event.target.value }))}
                    />
                </Field>
                <Field>
                    <FieldTitle>{t('terms.label.thumbnail')}</FieldTitle>
                    <CoverImageField
                        value={formData.thumbnail}
                        onChange={(thumbnail) => onFormDataChange((prev) => ({ ...prev, thumbnail }))}
                        onRequestImage={onRequestImage}
                        size={thumbnailSize}
                        t={t}
                    />
                </Field>
            </FieldGroup>
        </Dialog>
    )
}
