/**
 * 内容富文本编辑器：提供正文 HTML 编辑、常用格式工具栏与图片 URL 插入能力。
 * 复用约定：基于 Tiptap 构建，工具栏控件复用 shadcn Button，外部通过 value/onChange 受控。
 * 关键约束：图片来源必须由调用方校验；内容以 HTML 字符串存储，服务端仅按白名单字段持久化。
 */
'use client'

import ImageExtension from '@tiptap/extension-image'
import LinkExtension from '@tiptap/extension-link'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useRef, type ReactElement } from 'react'
import { Button } from '@components/ui/button'

export interface RichTextEditorLabels {
    bold: string
    italic: string
    heading: string
    bulletList: string
    orderedList: string
    quote: string
    link: string
    image: string
    undo: string
    redo: string
    linkPrompt: string
    imagePrompt: string
}

interface RichTextEditorProps {
    value: string
    onChange: (value: string) => void
    onRequestImage?: () => Promise<string | null>
    labels: RichTextEditorLabels
}

const CONTENT_CLASS = 'min-h-64 p-3 text-sm [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l [&_blockquote]:border-muted [&_blockquote]:pl-4 [&_h2]:text-lg [&_h2]:font-semibold [&_img]:my-2 [&_img]:max-w-full [&_li]:list-item [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-6'

export function RichTextEditor({ value, onChange, onRequestImage, labels }: RichTextEditorProps): ReactElement {
    const lastValue = useRef(value)
    const editor = useEditor({
        extensions: [
            StarterKit,
            ImageExtension,
            LinkExtension.configure({ openOnClick: false, autolink: true }),
        ],
        content: value,
        onUpdate: ({ editor: current }) => {
            const html = current.getHTML()
            lastValue.current = html
            onChange(html)
        },
    })

    useEffect(() => {
        if (editor === null || value === lastValue.current) return
        lastValue.current = value
        editor.commands.setContent(value)
    }, [editor, value])

    const run = (command: (current: NonNullable<typeof editor>) => void): void => {
        if (editor === null) return
        command(editor)
    }

    const isActive = (name: string, level?: number): boolean => level === undefined
        ? editor?.isActive(name) ?? false
        : editor?.isActive(name, { level }) ?? false

    const handleLink = (): void => {
        if (editor === null) return
        const href = editor.getAttributes('link').href
        const previous = typeof href === 'string' ? href : undefined
        const url = window.prompt(labels.linkPrompt, previous ?? 'https://')
        if (url === null) return
        if (url.trim() === '') {
            editor.chain().focus().extendMarkRange('link').unsetLink().run()
            return
        }
        editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run()
    }

    const handleImage = async (): Promise<void> => {
        if (editor === null) return
        const url = onRequestImage === undefined
            ? window.prompt(labels.imagePrompt, 'https://')
            : await onRequestImage()
        if (url === null || url.trim() === '') return
        editor.chain().focus().setImage({ src: url.trim() }).run()
    }

    return (
        <div className="rounded-md border">
            <div className="flex flex-wrap gap-1 border-b p-2">
                <Button type="button" size="sm" variant={isActive('bold') ? 'secondary' : 'outline'} onClick={() => run((current) => { current.chain().focus().toggleBold().run() })}>{labels.bold}</Button>
                <Button type="button" size="sm" variant={isActive('italic') ? 'secondary' : 'outline'} onClick={() => run((current) => { current.chain().focus().toggleItalic().run() })}>{labels.italic}</Button>
                <Button type="button" size="sm" variant={isActive('heading', 2) ? 'secondary' : 'outline'} onClick={() => run((current) => { current.chain().focus().toggleHeading({ level: 2 }).run() })}>{labels.heading}</Button>
                <Button type="button" size="sm" variant={isActive('bulletList') ? 'secondary' : 'outline'} onClick={() => run((current) => { current.chain().focus().toggleBulletList().run() })}>{labels.bulletList}</Button>
                <Button type="button" size="sm" variant={isActive('orderedList') ? 'secondary' : 'outline'} onClick={() => run((current) => { current.chain().focus().toggleOrderedList().run() })}>{labels.orderedList}</Button>
                <Button type="button" size="sm" variant={isActive('blockquote') ? 'secondary' : 'outline'} onClick={() => run((current) => { current.chain().focus().toggleBlockquote().run() })}>{labels.quote}</Button>
                <Button type="button" size="sm" variant={isActive('link') ? 'secondary' : 'outline'} onClick={handleLink}>{labels.link}</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => void handleImage()}>{labels.image}</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => run((current) => { current.chain().focus().undo().run() })}>{labels.undo}</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => run((current) => { current.chain().focus().redo().run() })}>{labels.redo}</Button>
            </div>
            <EditorContent editor={editor} className={CONTENT_CLASS} />
        </div>
    )
}
