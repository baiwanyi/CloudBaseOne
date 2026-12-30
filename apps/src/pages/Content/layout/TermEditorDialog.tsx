/**
 * 分类新增/编辑弹窗：填写分类名称与标识并提交表单。
 * 复用约定：由 TermsPage 注入表单状态与回调，提交前校验由 useTermsMutations 统一处理；弹窗复用 @packages/components/Dialog。
 * 关键约束：提交期间禁用保存按钮防重入；组件内不访问服务层。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Input } from '@components/ui/input'
import { Button } from '@packages/components/Button'
import { Dialog } from '@packages/components/Dialog'
import type { TermFormData } from '../Content.types'
import type { Dispatch, ReactElement, SetStateAction, SubmitEvent } from 'react'

interface TermEditorDialogProps {
    isOpen: boolean
    isEdit: boolean
    isPending: boolean
    formData: TermFormData
    onOpenChange: (open: boolean) => void
    onFormDataChange: Dispatch<SetStateAction<TermFormData>>
    onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
    onCancel: () => void
}

export function TermEditorDialog({
    isOpen,
    isEdit,
    isPending,
    formData,
    onOpenChange,
    onFormDataChange,
    onSubmit,
    onCancel,
}: TermEditorDialogProps): ReactElement {
    const { t } = useTranslation()
    return (
        <Dialog
            open={isOpen}
            onOpenChange={onOpenChange}
            title={isEdit ? t('common.edit') : t('common.create')}
            showFooter={false}
            isContentScrollable={false}
        >
            <form className="flex flex-col gap-4" onSubmit={onSubmit}>
                <Input
                    value={formData.name}
                    onChange={(event) => onFormDataChange((prev) => ({ ...prev, name: event.target.value }))}
                    placeholder={t('terms.label.name')}
                    required
                />
                <Input
                    value={formData.slug}
                    onChange={(event) => onFormDataChange((prev) => ({ ...prev, slug: event.target.value }))}
                    placeholder={t('terms.label.slug')}
                    required
                />
                <div className="flex flex-col-reverse sm:flex-row sm:justify-end sm:gap-x-2">
                    <Button type="button" variant="outline" onClick={onCancel}>
                        {t('common.cancel')}
                    </Button>
                    <Button type="submit" disabled={isPending}>
                        {t('common.save')}
                    </Button>
                </div>
            </form>
        </Dialog>
    )
}
