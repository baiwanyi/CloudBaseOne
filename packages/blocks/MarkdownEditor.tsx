/**
 * Markdown 富文本编辑器：基于 @baiwanyi/mdeditor 提供正文编辑、格式工具与媒体库图片插入。
 * 复用约定：经 createLocalHost 桥接受控 value/onChange，图片经 onRequestImage 回调获取长期 CDN 地址。
 * 关键约束：正文以 Markdown 原文存储，工具条仅保留本地可用动作；path 为宿主不透明快照路径。
 */
'use client'

import { MarkdownEditor } from '@baiwanyi/mdeditor'
import { createLocalHost } from '@baiwanyi/mdeditor/adapters/browser'
import { useMemo, useState, type ReactElement } from 'react'
import { Button } from '@components/ui/button'
import type { MarkdownEditorOptions } from '@baiwanyi/mdeditor'
import type { LocalHost } from '@baiwanyi/mdeditor/adapters/browser'
import '@baiwanyi/mdeditor/styles.css'

export interface MarkdownEditorLabels {
    image: string
    imagePrompt: string
}

const DEFAULT_LABELS: MarkdownEditorLabels = {
    image: '插入图片',
    imagePrompt: '请输入图片地址',
}

export interface MarkdownEditorFieldProps {
    value: string
    onChange: (value: string) => void
    onRequestImage?: () => Promise<string | null>
    labels?: MarkdownEditorLabels
    /** 宿主快照路径，同一页面多实例须各自唯一 */
    path: string
}

export function MarkdownEditorField({
    value,
    onChange,
    onRequestImage,
    labels = DEFAULT_LABELS,
    path,
}: MarkdownEditorFieldProps): ReactElement {
    const [host] = useState<LocalHost>(() =>
        createLocalHost({
            load: async () => ({ content: value, version: 1 }),
            save: async (markdown) => {
                onChange(markdown)
            },
        }),
    )

    const options = useMemo<MarkdownEditorOptions>(
        () => ({
            host,
            path,
            syncDebounceMs: 0,
            toolbar: {
                selection: ['blockType', 'inlineFormat', 'copy', 'more'],
                blockMenu: ['convert', 'tableActions', 'duplicate', 'copyText', 'delete'],
                documentActions: [],
            },
        }),
        [host, path],
    )

    const handleImage = async (): Promise<void> => {
        const url =
            onRequestImage === undefined ? window.prompt(labels.imagePrompt, 'https://') : await onRequestImage()
        if (url === null || url.trim() === '') return
        host.emit({ kind: 'insert', payload: { image: { src: url.trim(), alt: 'image' }, text: null } })
    }

    return (
        <div className="flex flex-col gap-2">
            <div className="flex justify-end">
                <Button type="button" size="sm" variant="outline" onClick={() => void handleImage()}>
                    {labels.image}
                </Button>
            </div>
            <div className="h-96 rounded-md border">
                <MarkdownEditor options={options} />
            </div>
        </div>
    )
}
