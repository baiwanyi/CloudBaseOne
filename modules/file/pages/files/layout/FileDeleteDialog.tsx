/**
 * 文件删除确认弹窗：二次确认删除目标文件，展示删除中状态。
 * 复用约定：目标文件与加载状态由 FilesPage 注入，确认后由页面调用 delete 接口。
 * 关键约束：无业务状态；被引用文件的拒绝由服务端 409 透出，页面统一 toast 提示。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import type { ReactElement } from 'react'

export interface FileDeleteDialogProps {
    open: boolean
    fileName: string
    isDeleting: boolean
    onConfirm: () => void
    onClose: () => void
}

export const FileDeleteDialog = ({
    open,
    fileName,
    isDeleting,
    onConfirm,
    onClose,
}: FileDeleteDialogProps): ReactElement => (
    <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
    >
        <DialogContent>
            <DialogHeader>
                <DialogTitle>删除文件</DialogTitle>
                <DialogDescription>确认删除文件「{fileName}」？存在业务引用的文件将被拒绝删除。</DialogDescription>
            </DialogHeader>
            <DialogFooter>
                <Button variant="outline" onClick={onClose}>
                    取消
                </Button>
                <Button variant="destructive" disabled={isDeleting} onClick={onConfirm}>
                    {isDeleting ? '删除中...' : '确认删除'}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
)
