/**
 * 媒体改名弹窗：编辑媒体展示标题并提交保存。
 * 复用约定：表单状态由父级 useFormDialog 管理并经 props 注入，不直接调用服务层。
 * 关键约束：提交前校验必填项，等待态由父级汇总控制按钮禁用。
 */
'use client'

import { useTranslation } from '@apps/hooks/useTranslation'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import type { MediaRenameForm } from '../Media.types'
import type { Dispatch, ReactElement, SetStateAction } from 'react'

interface MediaRenameDialogProps {
    isOpen: boolean
    formData: MediaRenameForm
    onFormDataChange: Dispatch<SetStateAction<MediaRenameForm>>
    isPending: boolean
    onSubmit: () => void
    onClose: () => void
}

export function MediaRenameDialog({
    isOpen,
    formData,
    onFormDataChange,
    isPending,
    onSubmit,
    onClose,
}: MediaRenameDialogProps): ReactElement {
    const { t } = useTranslation()

    const handleTitleChange = (value: string): void => {
        onFormDataChange((prev) => ({ ...prev, title: value }))
    }

    return (
        <Dialog open={isOpen} onOpenChange={(nextOpen) => { if (!nextOpen) onClose() }}>
            <DialogContent className="max-w-md">
                <DialogHeader><DialogTitle>{t('media.renameTitle')}</DialogTitle></DialogHeader>
                <Input
                    value={formData.title}
                    placeholder={t('media.renamePlaceholder')}
                    onChange={(event) => handleTitleChange(event.target.value)}
                />
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
                    <Button disabled={isPending} onClick={onSubmit}>{t('common.save')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
