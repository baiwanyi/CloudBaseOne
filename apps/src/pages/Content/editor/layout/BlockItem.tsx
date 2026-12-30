/**
 * 块渲染组件：按块类型展示排版态或编辑态，并提供块级操作条（拖动、插入、上移、下移、删除）。
 * 复用约定：块模型与编辑回调来自 useBlockEditor，拖拽由 useBlockDrag 发起，行内排版复用 renderInlineMarkdown。
 * 关键约束：点击块进入编辑态时只聚焦一次并消费光标请求；Enter 拆分、块首退格与块尾 Delete 合并保持内容不丢失。
 */
'use client'

import { IconArrowDown, IconArrowUp, IconGripVertical, IconPhoto, IconPlus, IconTrash } from '@tabler/icons-react'
import { cn } from 'cn'
import { useEffect, useRef } from 'react'
import { Button } from '@packages/components/Button'
import type { UseBlockEditorResult } from '../hook/useBlockEditor'
import type {
    Block,
    CaretRequest,
    CodeBlock,
    HeadingBlock,
    HeadingLevel,
    ImageBlock,
    ListBlock,
    ParagraphBlock,
    QuoteBlock,
    RawBlock,
} from '../model/types'
import type { EditorTranslate } from '../translate'
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, ReactElement } from 'react'
import { renderInlineMarkdown } from '../model/inline'

const TEXTAREA_CLASS =
    'field-sizing-content w-full resize-none border-0 bg-transparent p-0 outline-none placeholder:text-muted-foreground'

const CHROME_CLASS = 'mb-1 flex items-center gap-0.5 lg:absolute lg:top-4 lg:-left-11 lg:mb-0 lg:flex-col'

const PLACEHOLDER_CLASS = 'text-muted-foreground'

const HEADING_TAGS: Readonly<Record<HeadingLevel, 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'>> = {
    1: 'h1',
    2: 'h2',
    3: 'h3',
    4: 'h4',
    5: 'h5',
    6: 'h6',
}

const HEADING_TEXT_CLASS: Readonly<Record<HeadingLevel, string>> = {
    1: 'text-3xl leading-tight font-bold',
    2: 'text-2xl leading-tight font-semibold',
    3: 'text-xl leading-snug font-semibold',
    4: 'text-lg leading-snug font-semibold',
    5: 'text-base leading-snug font-semibold',
    6: 'text-sm leading-snug font-semibold',
}

export interface BlockItemProps {
    block: Block
    index: number
    isSelected: boolean
    isEditing: boolean
    dropPlacement: 'before' | 'after' | null
    isDragging: boolean
    caret: CaretRequest | null
    editor: UseBlockEditorResult
    onSelect: (id: string) => void
    onOpenInserter: (afterId: string, trigger: HTMLElement) => void
    onStartDrag: (event: ReactPointerEvent<HTMLElement>, blockId: string) => void
    onRequestImage: () => Promise<string | null>
    t: EditorTranslate
}

interface TextareaOptions {
    readonly placeholder: string
    readonly ariaLabel: string
    readonly className?: string
    readonly canSplit?: boolean
    readonly spellCheck?: boolean
}

export function BlockItem({
    block,
    index,
    isSelected,
    isEditing,
    dropPlacement,
    isDragging,
    caret,
    editor,
    onSelect,
    onOpenInserter,
    onStartDrag,
    onRequestImage,
    t,
}: BlockItemProps): ReactElement {
    const textareaRef = useRef<HTMLTextAreaElement | null>(null)
    const { consumeCaret } = editor

    useEffect(() => {
        if (!isEditing) return
        const node = textareaRef.current
        if (node === null) return
        const isCaretRequest = caret !== null && caret.blockId === block.id
        if (!isCaretRequest && document.activeElement === node) return
        node.focus()
        if (!isCaretRequest || caret === null) return
        const length = node.value.length
        const position = caret.offset === 'end' ? length : Math.min(caret.offset, length)
        node.setSelectionRange(position, position)
        consumeCaret()
    }, [block.id, caret, consumeCaret, isEditing])

    const isFirst = index === 0
    const isLast = index === editor.doc.blocks.length - 1
    const canRemove = editor.doc.blocks.length > 1

    const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>, canSplit: boolean): void => {
        if (event.nativeEvent.isComposing) return
        const textarea = event.currentTarget
        if (event.key === 'Enter' && !event.shiftKey && canSplit) {
            event.preventDefault()
            editor.splitBlock(block.id, textarea.selectionStart)
            return
        }
        if (event.key === 'Backspace' && textarea.selectionStart === 0 && textarea.selectionEnd === 0) {
            event.preventDefault()
            editor.mergePrevBlock(block.id)
            return
        }
        if (
            event.key === 'Delete' &&
            textarea.selectionStart === textarea.value.length &&
            textarea.selectionEnd === textarea.value.length
        ) {
            event.preventDefault()
            editor.mergeNextBlock(block.id)
        }
    }

    const handleMoveUp = (): void => {
        const previous = editor.doc.blocks[index - 1]
        if (previous === undefined) return
        editor.moveBlock(block.id, previous.id)
    }

    const handleMoveDown = (): void => {
        const afterNext = editor.doc.blocks[index + 2]
        editor.moveBlock(block.id, afterNext === undefined ? null : afterNext.id)
    }

    const renderTextarea = (
        value: string,
        onChange: (nextValue: string) => void,
        options: TextareaOptions,
    ): ReactElement => (
        <textarea
            ref={textareaRef}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => handleTextareaKeyDown(event, options.canSplit ?? false)}
            placeholder={options.placeholder}
            aria-label={options.ariaLabel}
            rows={1}
            spellCheck={options.spellCheck ?? true}
            className={cn(TEXTAREA_CLASS, options.className)}
        />
    )

    const renderHeading = (heading: HeadingBlock): ReactElement => {
        if (isEditing) {
            return renderTextarea(
                heading.text,
                (text) => editor.updateBlock({ ...heading, text }),
                {
                    placeholder: t('content.editor.placeholder.heading'),
                    ariaLabel: t('content.editor.blockType.heading'),
                    className: cn('font-semibold', HEADING_TEXT_CLASS[heading.level]),
                    canSplit: true,
                },
            )
        }
        const HeadingTag = HEADING_TAGS[heading.level]
        return (
            <HeadingTag className={cn('min-h-7 wrap-break-word', HEADING_TEXT_CLASS[heading.level])}>
                {heading.text.length === 0 ? (
                    <span className={PLACEHOLDER_CLASS}>{t('content.editor.placeholder.heading')}</span>
                ) : (
                    renderInlineMarkdown(heading.text, block.id)
                )}
            </HeadingTag>
        )
    }

    const renderParagraph = (paragraph: ParagraphBlock): ReactElement => {
        if (isEditing) {
            return renderTextarea(
                paragraph.text,
                (text) => editor.updateBlock({ ...paragraph, text }),
                {
                    placeholder: t('content.editor.placeholder.paragraph'),
                    ariaLabel: t('content.editor.blockType.paragraph'),
                    className: 'text-base leading-8',
                    canSplit: true,
                },
            )
        }
        return (
            <p className="min-h-7 text-base leading-8 wrap-break-word">
                {paragraph.text.length === 0 ? (
                    <span className={PLACEHOLDER_CLASS}>{t('content.editor.placeholder.paragraph')}</span>
                ) : (
                    renderInlineMarkdown(paragraph.text, block.id)
                )}
            </p>
        )
    }

    const renderQuote = (quote: QuoteBlock): ReactElement => {
        if (isEditing) {
            return renderTextarea(
                quote.text,
                (text) => editor.updateBlock({ ...quote, text }),
                {
                    placeholder: t('content.editor.placeholder.quote'),
                    ariaLabel: t('content.editor.blockType.quote'),
                    className: 'border-l-2 border-primary pl-4 text-base leading-8',
                    canSplit: true,
                },
            )
        }
        return (
            <blockquote className="min-h-7 border-l-2 border-primary pl-4 text-base leading-8 wrap-break-word text-foreground/85">
                {quote.text.length === 0 ? (
                    <span className={PLACEHOLDER_CLASS}>{t('content.editor.placeholder.quote')}</span>
                ) : (
                    renderInlineMarkdown(quote.text, block.id)
                )}
            </blockquote>
        )
    }

    const renderList = (list: ListBlock): ReactElement => {
        if (isEditing) {
            return renderTextarea(
                list.items.join('\n'),
                (value) => editor.updateBlock({ ...list, items: value.split('\n') }),
                {
                    placeholder: t('content.editor.placeholder.list'),
                    ariaLabel: t('content.editor.blockType.list'),
                    className: 'text-base leading-8',
                },
            )
        }
        const listClass = cn(
            'flex flex-col gap-1 pl-5 text-base leading-8',
            list.ordered ? 'list-decimal' : 'list-disc',
        )
        const items = list.items.map((item, itemIndex) => {
            const itemKey = `${block.id}-item-${itemIndex}`
            return <li key={itemKey}>{item.length === 0 ? '\u00A0' : renderInlineMarkdown(item, itemKey)}</li>
        })
        return list.ordered ? <ol className={listClass}>{items}</ol> : <ul className={listClass}>{items}</ul>
    }

    const renderCode = (codeBlock: CodeBlock): ReactElement => {
        if (isEditing) {
            return renderTextarea(
                codeBlock.code,
                (code) => editor.updateBlock({ ...codeBlock, code }),
                {
                    placeholder: t('content.editor.placeholder.code'),
                    ariaLabel: t('content.editor.blockType.code'),
                    className: 'font-mono text-sm leading-6',
                    spellCheck: false,
                },
            )
        }
        return (
            <div className="rounded-lg bg-sidebar text-sidebar-foreground">
                {codeBlock.language.length > 0 && (
                    <span className="block px-3 pt-2 font-mono text-xs text-sidebar-foreground/60">
                        {codeBlock.language}
                    </span>
                )}
                <pre className="overflow-x-auto px-3 py-3 font-mono text-sm leading-6">
                    <code>
                        {codeBlock.code.length === 0 ? (
                            <span className="text-sidebar-foreground/50">
                                {t('content.editor.placeholder.code')}
                            </span>
                        ) : (
                            codeBlock.code
                        )}
                    </code>
                </pre>
            </div>
        )
    }

    const renderImage = (image: ImageBlock): ReactElement => {
        const handlePickImage = async (): Promise<void> => {
            const url = await onRequestImage()
            if (url === null) return
            editor.updateBlock({ ...image, url })
        }
        if (image.url.length === 0) {
            return (
                <div className="flex min-h-24 items-center justify-center rounded-lg border border-dashed border-border">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={(event) => {
                            event.stopPropagation()
                            void handlePickImage()
                        }}
                    >
                        <IconPhoto aria-hidden="true" />
                        {t('content.editor.image.choose')}
                    </Button>
                </div>
            )
        }
        return (
            <figure className="m-0">
                <img src={image.url} alt={image.alt} className="max-w-full rounded-lg" loading="lazy" />
                {image.alt.length > 0 && (
                    <figcaption className="mt-2 text-center text-xs text-muted-foreground">
                        {image.alt}
                    </figcaption>
                )}
            </figure>
        )
    }

    const renderRaw = (raw: RawBlock): ReactElement => {
        if (isEditing) {
            return renderTextarea(
                raw.markdown,
                (markdown) => editor.updateBlock({ ...raw, markdown }),
                {
                    placeholder: t('content.editor.placeholder.raw'),
                    ariaLabel: t('content.editor.blockType.raw'),
                    className: 'font-mono text-xs leading-6',
                    spellCheck: false,
                },
            )
        }
        return (
            <div className="rounded-lg border border-border bg-muted/40 p-3">
                <span className="mb-1 block text-[11px] font-medium text-muted-foreground">
                    {t('content.editor.blockType.raw')}
                </span>
                <pre className="font-mono text-xs leading-6 wrap-break-word whitespace-pre-wrap text-muted-foreground">
                    {raw.markdown}
                </pre>
            </div>
        )
    }

    const renderContent = (): ReactElement => {
        switch (block.type) {
            case 'heading':
                return renderHeading(block)
            case 'paragraph':
                return renderParagraph(block)
            case 'list':
                return renderList(block)
            case 'quote':
                return renderQuote(block)
            case 'code':
                return renderCode(block)
            case 'image':
                return renderImage(block)
            case 'divider':
                return <hr className="my-1 border-border" />
            case 'raw':
                return renderRaw(block)
        }
    }

    const blockLabel =
        block.type === 'heading'
            ? `${t('content.editor.blockType.heading')} · H${block.level}`
            : t(`content.editor.blockType.${block.type}`)

    const chrome = (
        <div
            className={cn(
                CHROME_CLASS,
                isSelected
                    ? 'flex'
                    : 'hidden lg:flex lg:opacity-0 lg:group-hover/block:opacity-100 lg:focus-within:opacity-100',
            )}
            onClick={(event) => event.stopPropagation()}
        >
            <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="hidden cursor-grab text-muted-foreground active:cursor-grabbing lg:inline-flex"
                aria-label={t('content.editor.block.drag')}
                title={t('content.editor.block.drag')}
                onPointerDown={(event) => onStartDrag(event, block.id)}
            >
                <IconGripVertical aria-hidden="true" />
            </Button>
            <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground"
                aria-label={t('content.editor.block.insertAfter')}
                title={t('content.editor.block.insertAfter')}
                onClick={(event) => onOpenInserter(block.id, event.currentTarget)}
            >
                <IconPlus aria-hidden="true" />
            </Button>
            <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground"
                aria-label={t('content.editor.block.moveUp')}
                title={t('content.editor.block.moveUp')}
                disabled={isFirst}
                onClick={handleMoveUp}
            >
                <IconArrowUp aria-hidden="true" />
            </Button>
            <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground"
                aria-label={t('content.editor.block.moveDown')}
                title={t('content.editor.block.moveDown')}
                disabled={isLast}
                onClick={handleMoveDown}
            >
                <IconArrowDown aria-hidden="true" />
            </Button>
            <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground hover:text-destructive"
                aria-label={t('content.editor.block.delete')}
                title={t('content.editor.block.delete')}
                disabled={!canRemove}
                onClick={() => editor.removeBlock(block.id)}
            >
                <IconTrash aria-hidden="true" />
            </Button>
        </div>
    )

    return (
        <div
            data-block-id={block.id}
            className={cn('group/block relative pt-4 pb-1', isDragging && 'opacity-50')}
            onClick={() => {
                if (isSelected && isEditing) return
                onSelect(block.id)
            }}
        >
            {dropPlacement === 'before' && (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 rounded bg-primary"
                />
            )}
            {dropPlacement === 'after' && (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 -bottom-0.5 z-10 h-0.5 rounded bg-primary"
                />
            )}
            <span
                className={cn(
                    'pointer-events-none absolute top-0 left-0 text-[11px] font-medium text-primary',
                    isSelected ? 'opacity-100' : 'opacity-0',
                )}
            >
                {blockLabel}
            </span>
            {chrome}
            <div
                className={cn(
                    '-mx-2 rounded-lg border px-2 py-2 transition-colors',
                    isSelected ? 'border-border bg-card shadow-sm' : 'border-transparent hover:bg-accent/60',
                )}
            >
                {renderContent()}
            </div>
        </div>
    )
}
