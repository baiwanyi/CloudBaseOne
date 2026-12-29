/**
 * 文件上传弹窗：提供拖拽与点击选择文件的入口，逐项展示等待、上传进度条、完成与失败状态。
 * 复用约定：上传经 @apps/hooks 的 useFileUpload，队列状态由 hook/useFileUploadQueue 管理；可上传类型与大小上限取 useUploadPolicy 的模块策略；
 * 按钮取 @packages/components/Button，弹窗结构复用 @components/ui/dialog，文件输入复用 @components/ui/input，进度条复用 @components/ui/progress。
 * 关键约束：仅按模块策略生成 accept 与提示，不做前端类型过滤，文件内容由上传核心按魔数校验并 toast 失败原因；
 * 上传按队列顺序执行；关闭弹窗时若无进行中任务则清空本次记录，进行中任务保留进度并在完成后继续刷新文件列表。
 */
'use client'

import { IconCloudUpload } from '@tabler/icons-react'
import { cn } from 'cn'
import { useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent, type ReactElement } from 'react'
import { useUploadPolicy } from '@apps/hooks'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Progress } from '@components/ui/progress'
import { Button } from '@packages/components/Button'
import { ALLOWED_UPLOAD_MIMES, type FileModule } from '@packages/contracts'
import { formatFileSize } from '@packages/shared-utils/format'
import { useFileUpload } from '../hook/useFileUpload'
import { useFileUploadQueue, type UploadStatus } from '../hook/useFileUploadQueue'

const UPLOAD_STATUS_LABEL: Record<UploadStatus, string> = {
    waiting: '等待中',
    uploading: '上传中',
    done: '已完成',
    error: '上传失败',
}

export interface FileUploadDialogProps {
    open: boolean
    module: FileModule
    onOpenChange: (open: boolean) => void
}

export function FileUploadDialog({ open, module, onOpenChange }: FileUploadDialogProps): ReactElement {
    const { upload } = useFileUpload()
    const { policy } = useUploadPolicy(module)
    const { items, enqueueFiles, clearWhenIdle } = useFileUploadQueue(module, upload)
    const [isDragOver, setIsDragOver] = useState(false)
    const fileInputRef = useRef<HTMLInputElement | null>(null)

    const handleOpenChange = (nextOpen: boolean): void => {
        if (!nextOpen) {
            clearWhenIdle()
            setIsDragOver(false)
        }
        onOpenChange(nextOpen)
    }

    const openFilePicker = (): void => {
        fileInputRef.current?.click()
    }

    const handleFileSelect = (event: ChangeEvent<HTMLInputElement>): void => {
        const selected = event.target.files
        if (selected !== null && selected.length > 0) {
            enqueueFiles(Array.from(selected))
        }
        event.target.value = ''
    }

    const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
        event.preventDefault()
        if (!isDragOver) setIsDragOver(true)
    }

    const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
        const related = event.relatedTarget
        if (!(related instanceof Node) || !event.currentTarget.contains(related)) {
            setIsDragOver(false)
        }
    }

    const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
        event.preventDefault()
        setIsDragOver(false)
        enqueueFiles(Array.from(event.dataTransfer.files))
    }

    const handleZoneKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            openFilePicker()
        }
    }

    const accept = (policy?.allowedMimes ?? ALLOWED_UPLOAD_MIMES).join(',')
    const hint =
        policy === null
            ? '支持白名单内图片、视频与文档，大小上限以上传策略为准'
            : `支持 ${policy.allowedExtensions.map((extension) => extension.toUpperCase()).join(' / ')}，单文件不超过 ${formatFileSize(policy.maxBytes)}`

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>上传文件</DialogTitle>
                    <DialogDescription>拖拽或选择文件，上传完成后会自动刷新文件列表</DialogDescription>
                </DialogHeader>
                <div
                    role="button"
                    tabIndex={0}
                    className={cn(
                        'flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-center transition-colors',
                        isDragOver
                            ? 'border-primary bg-primary/5'
                            : 'border-muted-foreground/25 hover:border-muted-foreground/50',
                    )}
                    onClick={openFilePicker}
                    onKeyDown={handleZoneKeyDown}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                >
                    <IconCloudUpload className="mb-2 size-10 text-muted-foreground" />
                    <p className="text-sm font-medium">拖拽文件到此处，或点击选择</p>
                    <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
                    <Input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        accept={accept}
                        className="hidden"
                        onClick={(event) => event.stopPropagation()}
                        onChange={handleFileSelect}
                    />
                </div>
                {items.length > 0 && (
                    <div className="max-h-60 space-y-2 overflow-y-auto rounded-md border p-3">
                        {items.map((item) => (
                            <div key={item.id} className="space-y-1">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="truncate">{item.fileName}</span>
                                    <span
                                        className={cn(
                                            'shrink-0 text-muted-foreground',
                                            item.status === 'error' && 'text-destructive',
                                            item.status === 'done' && 'text-primary',
                                        )}
                                    >
                                        {item.status === 'uploading'
                                            ? `${item.progress}%`
                                            : UPLOAD_STATUS_LABEL[item.status]}
                                    </span>
                                </div>
                                {item.status === 'uploading' && <Progress value={item.progress} />}
                            </div>
                        ))}
                    </div>
                )}
                <DialogFooter>
                    <Button variant="outline" onClick={() => handleOpenChange(false)}>
                        关闭
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
