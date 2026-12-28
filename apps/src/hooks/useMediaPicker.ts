/**
 * 媒体选择器 Hook：以 Promise 形式打开统一弹窗并返回所选 MediaItem.url。
 * 复用约定：复用 @packages/components/MediaPickerDialog，不改动 RichTextEditor 的 onRequestImage 契约。
 * 关键约束：关闭弹窗时 resolve(null)，避免悬挂 Promise；弹窗由调用方随 JSX 渲染。
 */
'use client'

import { createElement, useCallback, useState } from 'react'
import { MediaPickerDialog } from '@packages/components/MediaPickerDialog'
import type { FileModule, MediaItem } from '@packages/contracts'
import type { ReactElement } from 'react'

export interface UseMediaPickerResult {
    requestImage: () => Promise<string | null>
    dialog: ReactElement
}

/** 对外图片选择入口：返回 requestImage 与待渲染的 dialog；可按业务模块归类上传 */
export function useMediaPicker(module?: FileModule): UseMediaPickerResult {
    const [isOpen, setOpen] = useState(false)
    const [resolver, setResolver] = useState<((url: string | null) => void) | null>(null)

    const requestImage = useCallback((): Promise<string | null> => new Promise((resolve) => {
        setResolver(() => resolve)
        setOpen(true)
    }), [])

    const handleOpenChange = (nextOpen: boolean): void => {
        setOpen(nextOpen)
        if (!nextOpen) {
            resolver?.(null)
            setResolver(null)
        }
    }

    const handleSelect = (item: MediaItem): void => {
        resolver?.(item.url)
        setResolver(null)
        setOpen(false)
    }

    return {
        requestImage,
        dialog: createElement(MediaPickerDialog, {
            open: isOpen,
            onOpenChange: handleOpenChange,
            onSelect: handleSelect,
            ...(module === undefined ? {} : { module }),
        }),
    }
}
