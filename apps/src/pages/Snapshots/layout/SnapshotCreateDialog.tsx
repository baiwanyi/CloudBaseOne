/**
 * 新建快照弹窗：受控展示名称与描述输入，并呈现校验或提交错误。
 * 复用约定：表单状态与校验由 useSnapshotsMutations 经 props 注入，弹窗复用 @packages/components/Dialog。
 * 关键约束：创建过程由服务端同步导出并加密上传，提交期间禁用按钮防重复提交；失败保留输入与错误提示。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Input } from '@components/ui/input'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { Dialog } from '@packages/components/Dialog'
import { SNAPSHOT_DESCRIPTION_MAX_LENGTH, SNAPSHOT_NAME_MAX_LENGTH, type SnapshotFormData } from '../Snapshots.types'

export interface SnapshotCreateDialogProps {
    open: boolean
    formData: SnapshotFormData
    onFormChange: (formData: SnapshotFormData) => void
    isSubmitting: boolean
    error: string | null
    onSubmit: () => void
    onClose: () => void
}

export const SnapshotCreateDialog = ({
    open,
    formData,
    onFormChange,
    isSubmitting,
    error,
    onSubmit,
    onClose,
}: SnapshotCreateDialogProps): ReactElement => {
    const { t } = useTranslation()
    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
            title={t('snapshots.dialog.createTitle')}
            description={t('snapshots.dialog.createDescription')}
            footerActions={
                <>
                    <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
                        {t('common.cancel')}
                    </Button>
                    <Button disabled={isSubmitting} onClick={onSubmit}>
                        {isSubmitting ? t('snapshots.dialog.creating') : t('snapshots.action.create')}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                <label className="text-sm">
                    {t('common.name')}
                    <Input
                        className="mt-1"
                        maxLength={SNAPSHOT_NAME_MAX_LENGTH}
                        value={formData.name}
                        onChange={(event) => onFormChange({ ...formData, name: event.target.value })}
                        placeholder={t('snapshots.label.namePlaceholder')}
                    />
                </label>
                <label className="text-sm">
                    {t('snapshots.label.description')}
                    <Input
                        className="mt-1"
                        maxLength={SNAPSHOT_DESCRIPTION_MAX_LENGTH}
                        value={formData.description}
                        onChange={(event) => onFormChange({ ...formData, description: event.target.value })}
                        placeholder={t('snapshots.label.descriptionPlaceholder')}
                    />
                </label>
            </div>
            {error !== null && <Alert title={error} variant="destructive" />}
        </Dialog>
    )
}
