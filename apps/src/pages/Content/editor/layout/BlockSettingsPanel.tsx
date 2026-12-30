/**
 * 块设置面板：按选中块类型渲染可编辑属性（标题层级、列表顺序、代码语言、图片地址与替代文本）。
 * 复用约定：属性写入统一走 useBlockEditor.updateBlock，图片选择复用页面传入的 onRequestImage。
 * 关键约束：只暴露 Markdown 可表达的属性；连续输入由更新合并窗口收敛为单条历史。
 */
'use client'

import { IconPhoto } from '@tabler/icons-react'
import { cn } from 'cn'
import { Input } from '@components/ui/input'
import { Button } from '@packages/components/Button'
import type { UseBlockEditorResult } from '../hook/useBlockEditor'
import type { Block, CodeBlock, HeadingBlock, HeadingLevel, ImageBlock, ListBlock } from '../model/types'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'
import { BLOCK_META } from '../block-meta'

const HEADING_LEVELS: readonly HeadingLevel[] = [1, 2, 3, 4, 5, 6]

const LIST_OPTIONS: readonly { readonly isOrdered: boolean; readonly labelKey: string }[] = [
    { isOrdered: false, labelKey: 'content.editor.list.unordered' },
    { isOrdered: true, labelKey: 'content.editor.list.ordered' },
]

const SEGMENT_CLASS = 'h-7 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors'
const SEGMENT_ACTIVE_CLASS = 'bg-card text-foreground shadow-sm'

export interface BlockSettingsPanelProps {
    block: Block | null
    editor: UseBlockEditorResult
    onRequestImage: () => Promise<string | null>
    t: EditorTranslate
}

export function BlockSettingsPanel({
    block,
    editor,
    onRequestImage,
    t,
}: BlockSettingsPanelProps): ReactElement {
    if (block === null) {
        return <p className="px-4 py-4 text-sm text-muted-foreground">{t('content.editor.panel.blockEmpty')}</p>
    }

    const meta = BLOCK_META[block.type]
    const Icon = meta.icon

    const renderHeadingSettings = (heading: HeadingBlock): ReactElement => (
        <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t('content.editor.field.level')}</span>
            <div
                className="grid grid-cols-6 gap-1 rounded-lg bg-secondary p-1"
                role="group"
                aria-label={t('content.editor.field.level')}
            >
                {HEADING_LEVELS.map((level) => (
                    <button
                        key={level}
                        type="button"
                        aria-pressed={heading.level === level}
                        className={cn(SEGMENT_CLASS, heading.level === level && SEGMENT_ACTIVE_CLASS)}
                        onClick={() => editor.updateBlock({ ...heading, level })}
                    >
                        {`H${level}`}
                    </button>
                ))}
            </div>
        </div>
    )

    const renderListSettings = (list: ListBlock): ReactElement => (
        <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t('content.editor.field.order')}</span>
            <div
                className="grid grid-cols-2 gap-1 rounded-lg bg-secondary p-1"
                role="group"
                aria-label={t('content.editor.field.order')}
            >
                {LIST_OPTIONS.map((option) => (
                    <button
                        key={option.labelKey}
                        type="button"
                        aria-pressed={list.ordered === option.isOrdered}
                        className={cn(SEGMENT_CLASS, list.ordered === option.isOrdered && SEGMENT_ACTIVE_CLASS)}
                        onClick={() => editor.updateBlock({ ...list, ordered: option.isOrdered })}
                    >
                        {t(option.labelKey)}
                    </button>
                ))}
            </div>
        </div>
    )

    const renderCodeSettings = (code: CodeBlock): ReactElement => (
        <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="block-code-language">
                {t('content.editor.field.language')}
            </label>
            <Input
                id="block-code-language"
                value={code.language}
                onChange={(event) => editor.updateBlock({ ...code, language: event.target.value })}
                placeholder="text"
                spellCheck={false}
            />
        </div>
    )

    const renderImageSettings = (image: ImageBlock): ReactElement => {
        const handlePickImage = async (): Promise<void> => {
            const url = await onRequestImage()
            if (url === null) return
            editor.updateBlock({ ...image, url })
        }
        return (
            <>
                <div className="flex flex-col gap-2">
                    <label className="text-xs font-medium text-muted-foreground" htmlFor="block-image-url">
                        {t('content.editor.field.url')}
                    </label>
                    <Input
                        id="block-image-url"
                        value={image.url}
                        onChange={(event) => editor.updateBlock({ ...image, url: event.target.value })}
                        placeholder="https://"
                        spellCheck={false}
                    />
                    <div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                void handlePickImage()
                            }}
                        >
                            <IconPhoto aria-hidden="true" />
                            {t('content.editor.image.change')}
                        </Button>
                    </div>
                </div>
                <div className="flex flex-col gap-2">
                    <label className="text-xs font-medium text-muted-foreground" htmlFor="block-image-alt">
                        {t('content.editor.field.alt')}
                    </label>
                    <Input
                        id="block-image-alt"
                        value={image.alt}
                        onChange={(event) => editor.updateBlock({ ...image, alt: event.target.value })}
                        placeholder={t('content.editor.field.altPlaceholder')}
                    />
                </div>
            </>
        )
    }

    const renderSettings = (): ReactElement => {
        switch (block.type) {
            case 'heading':
                return renderHeadingSettings(block)
            case 'list':
                return renderListSettings(block)
            case 'code':
                return renderCodeSettings(block)
            case 'image':
                return renderImageSettings(block)
            default:
                return <p className="text-xs text-muted-foreground">{t('content.editor.block.noProps')}</p>
        }
    }

    return (
        <div className="flex flex-col gap-5 p-4">
            <div className="flex items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
                    <Icon className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{t(meta.labelKey)}</p>
                    <p className="text-xs text-muted-foreground">{t(meta.descriptionKey)}</p>
                </div>
            </div>
            {renderSettings()}
        </div>
    )
}
