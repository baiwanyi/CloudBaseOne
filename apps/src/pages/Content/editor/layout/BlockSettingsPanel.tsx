/**
 * 块设置面板：按编辑器当前顶层块类型渲染可编辑属性（标题层级、列表顺序、代码语言、图片地址与替代文本）。
 * 复用约定：属性读取来自 mdeditor 的 activeBlock 事件，写入统一经 onApplyBlockAttrs 生成属性补丁；
 * 图片选择复用页面传入的 onRequestImage，块类型展示信息取自 block-meta。
 * 关键约束：只暴露 Markdown 可表达的属性，字段与当前块类型不匹配时编辑器会忽略；
 * 输入框受控于当前块快照，连续输入会逐次回写，不保留本地副本。
 */
'use client'

import { IconPhoto } from '@tabler/icons-react'
import { cn } from 'cn'
import { Input } from '@components/ui/input'
import { Button } from '@packages/components/Button'
import type { EditorTranslate } from '../translate'
import type { EditorActiveBlock, EditorBlockAttrsPatch } from '@baiwanyi/mdeditor'
import type { ReactElement } from 'react'
import { readBlockMeta } from '../block-meta'

const HEADING_LEVELS: readonly number[] = [1, 2, 3, 4, 5, 6]

const LIST_OPTIONS: readonly { readonly isOrdered: boolean; readonly labelKey: string }[] = [
    { isOrdered: false, labelKey: 'content.editor.list.unordered' },
    { isOrdered: true, labelKey: 'content.editor.list.ordered' },
]

const SEGMENT_CLASS = 'h-7 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors'
const SEGMENT_ACTIVE_CLASS = 'bg-card text-foreground shadow-sm'

export interface BlockSettingsPanelProps {
    block: EditorActiveBlock | null
    onApplyBlockAttrs: (patch: EditorBlockAttrsPatch) => void
    onRequestImage: () => Promise<string | null>
    t: EditorTranslate
}

export function BlockSettingsPanel({
    block,
    onApplyBlockAttrs,
    onRequestImage,
    t,
}: BlockSettingsPanelProps): ReactElement {
    if (block === null) {
        return <p className="px-4 py-4 text-sm text-muted-foreground">{t('content.editor.panel.blockEmpty')}</p>
    }

    const meta = readBlockMeta(block.type)
    const Icon = meta.icon

    const renderHeadingSettings = (headingLevel: number): ReactElement => (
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
                        aria-pressed={headingLevel === level}
                        className={cn(SEGMENT_CLASS, headingLevel === level && SEGMENT_ACTIVE_CLASS)}
                        onClick={() => onApplyBlockAttrs({ headingLevel: level })}
                    >
                        {`H${level}`}
                    </button>
                ))}
            </div>
        </div>
    )

    const renderListSettings = (isOrdered: boolean): ReactElement => (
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
                        aria-pressed={isOrdered === option.isOrdered}
                        className={cn(SEGMENT_CLASS, isOrdered === option.isOrdered && SEGMENT_ACTIVE_CLASS)}
                        onClick={() => onApplyBlockAttrs({ isListOrdered: option.isOrdered })}
                    >
                        {t(option.labelKey)}
                    </button>
                ))}
            </div>
        </div>
    )

    const renderCodeSettings = (language: string): ReactElement => (
        <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="block-code-language">
                {t('content.editor.field.language')}
            </label>
            <Input
                id="block-code-language"
                value={language}
                onChange={(event) => onApplyBlockAttrs({ codeLanguage: event.target.value })}
                placeholder="text"
                spellCheck={false}
            />
        </div>
    )

    const renderImageSettings = (image: { readonly src: string; readonly alt: string }): ReactElement => {
        const handlePickImage = async (): Promise<void> => {
            const url = await onRequestImage()
            if (url === null) return
            onApplyBlockAttrs({ image: { src: url } })
        }
        return (
            <>
                <div className="flex flex-col gap-2">
                    <label className="text-xs font-medium text-muted-foreground" htmlFor="block-image-url">
                        {t('content.editor.field.url')}
                    </label>
                    <Input
                        id="block-image-url"
                        value={image.src}
                        onChange={(event) => onApplyBlockAttrs({ image: { src: event.target.value } })}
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
                        onChange={(event) => onApplyBlockAttrs({ image: { alt: event.target.value } })}
                        placeholder={t('content.editor.field.altPlaceholder')}
                    />
                </div>
            </>
        )
    }

    const renderSettings = (): ReactElement => {
        if (block.headingLevel !== undefined) {
            return renderHeadingSettings(block.headingLevel)
        }
        if (block.isListOrdered !== undefined) {
            return renderListSettings(block.isListOrdered)
        }
        if (block.codeLanguage !== undefined) {
            return renderCodeSettings(block.codeLanguage)
        }
        if (block.image !== undefined) {
            return renderImageSettings(block.image)
        }
        return <p className="text-xs text-muted-foreground">{t('content.editor.block.noProps')}</p>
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
