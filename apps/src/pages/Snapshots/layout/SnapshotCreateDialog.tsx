/**
 * 新建快照弹窗：填写名称与描述后提交创建，创建过程由服务端同步导出并加密上传。
 * 复用约定：提交经页面注入的 create 回调调用后端，弹窗与按钮复用 shadcn 组件。
 * 关键约束：名称必填且不超过 64 字符、描述不超过 200 字符；成功后清空输入并关闭，失败保留输入与错误提示。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import type { SnapshotCreateInput } from '@packages/contracts'

const NAME_MAX_LENGTH = 64
const DESCRIPTION_MAX_LENGTH = 200

export interface SnapshotCreateDialogProps {
    open: boolean
    isSubmitting: boolean
    error: string | null
    onSubmit: (input: SnapshotCreateInput) => Promise<boolean>
    onClose: () => void
}

export const SnapshotCreateDialog = ({
    open,
    isSubmitting,
    error,
    onSubmit,
    onClose,
}: SnapshotCreateDialogProps): ReactElement => {
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [validationError, setValidationError] = useState<string | null>(null)

    const handleClose = (): void => {
        setName('')
        setDescription('')
        setValidationError(null)
        onClose()
    }

    const handleSubmit = async (): Promise<void> => {
        const trimmedName = name.trim()
        const trimmedDescription = description.trim()
        if (trimmedName.length === 0) {
            setValidationError('请输入快照名称')
            return
        }
        if (trimmedName.length > NAME_MAX_LENGTH) {
            setValidationError(`快照名称不能超过 ${NAME_MAX_LENGTH} 字符`)
            return
        }
        if (trimmedDescription.length > DESCRIPTION_MAX_LENGTH) {
            setValidationError(`快照描述不能超过 ${DESCRIPTION_MAX_LENGTH} 字符`)
            return
        }
        setValidationError(null)
        const didCreate = await onSubmit({
            name: trimmedName,
            ...(trimmedDescription.length === 0 ? {} : { description: trimmedDescription }),
        })
        if (didCreate) handleClose()
    }

    const message = validationError ?? error

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) handleClose()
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
                            maxLength={NAME_MAX_LENGTH}
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            placeholder="例如：发版前备份"
                        />
                    </label>
                    <label className="text-sm">
                        描述（选填）
                        <Input
                            className="mt-1"
                            maxLength={DESCRIPTION_MAX_LENGTH}
                            value={description}
                            onChange={(event) => setDescription(event.target.value)}
                            placeholder="记录本次备份用途"
                        />
                    </label>
                </div>
                {message !== null && <p className="text-sm text-destructive">{message}</p>}
                <DialogFooter>
                    <Button variant="outline" disabled={isSubmitting} onClick={handleClose}>
                        取消
                    </Button>
                    <Button disabled={isSubmitting} onClick={() => void handleSubmit()}>
                        {isSubmitting ? '创建中...' : '创建快照'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
