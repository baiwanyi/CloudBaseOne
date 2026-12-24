/**
 * 系统配置新增/编辑弹窗：承载配置键与配置值表单及 secret 留空规则。
 * 复用约定：由 OptionsPage 注入表单状态与提交回调，错误文案就近展示在弹窗内。
 * 关键约束：编辑时禁止修改键名；secret 类型留空表示保持原密文，提交期间禁用按钮防重入。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Textarea } from '@components/ui/textarea'
import type { EditorState } from '../Options.types'
import type { ReactElement, SubmitEvent } from 'react'

interface OptionEditorDialogProps {
    open: boolean
    editing: EditorState | null
    formKey: string
    formValue: string
    error: string | null
    isSubmitting: boolean
    onFormKeyChange: (value: string) => void
    onFormValueChange: (value: string) => void
    onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
    onClose: () => void
}

export const OptionEditorDialog = ({
    open,
    editing,
    formKey,
    formValue,
    error,
    isSubmitting,
    onFormKeyChange,
    onFormValueChange,
    onSubmit,
    onClose,
}: OptionEditorDialogProps): ReactElement => {
    const { t } = useTranslation()

    return (
        <Dialog open={open} onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{editing ? t('common.edit') : t('common.create')}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={onSubmit}>
                    {error && <p className="text-sm text-destructive">{error}</p>}
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">{t('options.label.key')}</span>
                        <Input
                            value={formKey}
                            onChange={(event) => onFormKeyChange(event.target.value)}
                            disabled={editing !== null}
                            required
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">
                            {editing?.isSecret ? t('options.secretHint') : t('options.label.value')}
                        </span>
                        <Textarea
                            value={formValue}
                            onChange={(event) => onFormValueChange(event.target.value)}
                            required={editing?.isSecret !== true}
                        />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            {t('common.cancel')}
                        </Button>
                        <Button type="submit" disabled={isSubmitting}>{t('common.save')}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
