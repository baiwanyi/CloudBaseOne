/**
 * 内容 Markdown 编辑器：基于 MDEditor 提供正文编辑、常用格式与媒体库图片插入能力。
 * 复用约定：经 createLocalHost 将受控 value/onChange 桥接为宿主协议，插图复用 onRequestImage 媒体选择器。
 * 关键约束：正文以 Markdown 原文存储；宿主未声明扩展能力，工具条仅保留本地可用的编辑动作。
 */
'use client'

import { MarkdownEditor } from '@baiwanyi/mdeditor'
import { createLocalHost } from '@baiwanyi/mdeditor/adapters/browser'
import { useMemo, useState, type ReactElement } from 'react'
import { Button } from '@components/ui/button'
import type { MarkdownEditorOptions } from '@baiwanyi/mdeditor'
import type { LocalHost } from '@baiwanyi/mdeditor/adapters/browser'
import '@baiwanyi/mdeditor/styles.css'

export interface RichTextEditorLabels {
    image: string
    imagePrompt: string
}

interface RichTextEditorProps {
    value: string
    onChange: (value: string) => void
    onRequestImage?: () => Promise<string | null>
    labels: RichTextEditorLabels
}

export function RichTextEditor({ value, onChange, onRequestImage, labels }: RichTextEditorProps): ReactElement {
    const [host] = useState<LocalHost>(() => createLocalHost({
        load: async () => ({ content: value, version: 1 }),
        save: async (markdown) => { onChange(markdown) },
    }))

    const options = useMemo<MarkdownEditorOptions>(() => ({
        host,
        path: 'content/post.md',
        syncDebounceMs: 0,
        toolbar: {
            selection: ['blockType', 'inlineFormat', 'copy', 'more'],
            blockMenu: ['convert', 'tableActions', 'duplicate', 'copyText', 'delete'],
            documentActions: [],
        },
    }), [host])

    const handleImage = async (): Promise<void> => {
        const url = onRequestImage === undefined
            ? window.prompt(labels.imagePrompt, 'https://')
            : await onRequestImage()
        if (url === null || url.trim() === '') return
        host.emit({ kind: 'insert', payload: { image: { src: url.trim(), alt: 'image' }, text: null } })
    }

    return (
        <div className="flex flex-col gap-2">
            <div className="flex justify-end">
                <Button type="button" size="sm" variant="outline" onClick={() => void handleImage()}>{labels.image}</Button>
            </div>
            <div className="h-96 rounded-md border">
                <MarkdownEditor options={options} />
            </div>
        </div>
    )
}
