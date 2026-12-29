/**
 * 文件详情弹窗：展示文件元数据、存储路径与业务引用列表。
 * 复用约定：详情与加载状态由 FilesPage 注入，详情内容复用 FileDetailContent；无业务状态。
 * 关键约束：加载中显示骨架、无详情时显示空态，引用来源只读展示。
 */
'use client'

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Skeleton } from '@components/ui/skeleton'
import type { FileDetail } from '@packages/contracts'
import { FileDetailContent } from './FileDetailContent'
import type { ReactElement } from 'react'

export interface FileDetailDialogProps {
    open: boolean
    detail: FileDetail | null
    moduleLabels: ReadonlyMap<string, string>
    isLoading: boolean
    onClose: () => void
}

export const FileDetailDialog = ({
    open,
    detail,
    moduleLabels,
    isLoading,
    onClose,
}: FileDetailDialogProps): ReactElement => {
    let content: ReactElement
    if (isLoading) {
        content = (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        )
    } else if (detail === null) {
        content = <p className="py-4 text-center text-sm text-muted-foreground">暂无文件详情</p>
    } else {
        content = <FileDetailContent detail={detail} moduleLabels={moduleLabels} />
    }

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
        >
            <DialogContent className="sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>文件详情{detail === null ? '' : ` - ${detail.fileName}`}</DialogTitle>
                    <DialogDescription>登记信息与业务引用关系；存在引用的文件不可删除</DialogDescription>
                </DialogHeader>
                {content}
            </DialogContent>
        </Dialog>
    )
}
