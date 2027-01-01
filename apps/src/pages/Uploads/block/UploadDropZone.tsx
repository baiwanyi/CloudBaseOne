/**
 * 文件上传拖拽区：提供点击、键盘与拖拽三种选文件入口，以 Empty 套件展示拖拽提示与拖入高亮。
 * 复用约定：展示复用 @packages/components/Empty，隐藏文件框取 @components/ui/input；accept 与提示文案由调用方按模块策略传入。
 * 关键约束：不做前端类型过滤，选择与拖入的文件经 onFiles 原样回传，由上传核心按魔数校验并提示失败原因；
 * 文件框点击 stopPropagation 避免与拖拽区的选择触发叠加。
 */
'use client'

import { IconCloudUpload } from '@tabler/icons-react'
import { cn } from 'cn'
import { useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Input } from '@components/ui/input'
import { Empty } from '@packages/components/Empty'

interface UploadDropZoneProps {
    accept: string
    hint: string
    onFiles: (files: File[]) => void
}

export function UploadDropZone({ accept, hint, onFiles }: UploadDropZoneProps): ReactElement {
    const { t } = useTranslation()
    const [isDragOver, setIsDragOver] = useState(false)
    const fileInputRef = useRef<HTMLInputElement | null>(null)

    const openFilePicker = (): void => {
        fileInputRef.current?.click()
    }

    const handleFileSelect = (event: ChangeEvent<HTMLInputElement>): void => {
        const selected = event.target.files
        if (selected !== null && selected.length > 0) {
            onFiles(Array.from(selected))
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
        onFiles(Array.from(event.dataTransfer.files))
    }

    const handleZoneKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            openFilePicker()
        }
    }

    return (
        <div
            role="button"
            tabIndex={0}
            className={cn(
                'cursor-pointer rounded-lg border-2 border-dashed transition-colors',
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
            <Empty icon={IconCloudUpload} title={t('files.dropzone.title')} description={hint} />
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
    )
}
