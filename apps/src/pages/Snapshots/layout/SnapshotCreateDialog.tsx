/**
 * 新建快照弹窗：受控展示名称与描述输入，并呈现校验或提交错误。
 * 复用约定：表单状态与校验由 useSnapshotsMutations 经 props 注入，弹窗与按钮复用 shadcn 组件。
 * 关键约束：创建过程由服务端同步导出并加密上传，提交期间禁用按钮防重复提交；失败保留输入与错误提示。
 */
'use client'

import { type ReactElement } from 'react'
import { Button } from '@components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import { Input } from '@components/ui/input'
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
}: SnapshotCreateDialogProps): ReactElement => (
    <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
    >
        <DialogContent className="max-w-lg">
            <DialogHeader>
                <DialogTitle>新建数据快照</DialogTitle>
                <DialogDescription>立即导出当前租户业务数据并加密保存到云存储，生成期间请勿重复提交</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-3">
                <label className="text-sm">
                    名称
                    <Input
                        className="mt-1"
                        maxLength={SNAPSHOT_NAME_MAX_LENGTH}
                        value={formData.name}
                        onChange={(event) => onFormChange({ ...formData, name: event.target.value })}
                        placeholder="例如：发版前备份"
                    />
                </label>
                <label className="text-sm">
                    描述（选填）
                    <Input
                        className="mt-1"
                        maxLength={SNAPSHOT_DESCRIPTION_MAX_LENGTH}
                        value={formData.description}
                        onChange={(event) => onFormChange({ ...formData, description: event.target.value })}
                        placeholder="记录本次备份用途"
                    />
                </label>
            </div>
            {error !== null && <p className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
                <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
                    取消
                </Button>
                <Button disabled={isSubmitting} onClick={onSubmit}>
                    {isSubmitting ? '创建中...' : '创建快照'}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
)
