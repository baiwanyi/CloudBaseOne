/**
 * 块属性字段分发：按当前块快照的字段渲染标题层级、列表顺序、代码语言或图片属性。
 * 复用约定：属性写入统一经 onApplyBlockAttrs 回传补丁，图片字段委托 BlockImageField；
 * 标题/列表/代码为无状态受控字段，层级选项与分段样式常量集中在本文件。
 * 关键约束：按快照字段是否存在选择唯一字段，优先级顺序与编辑器快照字段一一对应；
 * 无匹配字段时展示无属性占位，不渲染表单控件。
 */
'use client'

import { cn } from 'cn'
import { Input } from '@components/ui/input'
import { BlockImageField } from './BlockImageField'
import type { EditorTranslate } from '../translate'
import type { EditorActiveBlock, EditorBlockAttrsPatch } from '@baiwanyi/mdeditor'
import type { ReactElement } from 'react'

const HEADING_LEVELS: readonly number[] = [1, 2, 3, 4, 5, 6]

const LIST_OPTIONS: readonly { readonly isOrdered: boolean; readonly labelKey: string }[] = [
    { isOrdered: false, labelKey: 'content.editor.list.unordered' },
    { isOrdered: true, labelKey: 'content.editor.list.ordered' },
]

const SEGMENT_CLASS = 'h-7 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors'
const SEGMENT_ACTIVE_CLASS = 'bg-card text-foreground shadow-sm'

interface HeadingFieldProps {
    readonly headingLevel: number
    readonly onApplyBlockAttrs: (patch: EditorBlockAttrsPatch) => void
    readonly t: EditorTranslate
}

function HeadingField({ headingLevel, onApplyBlockAttrs, t }: HeadingFieldProps): ReactElement {
    return (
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
}

interface ListFieldProps {
    readonly isOrdered: boolean
    readonly onApplyBlockAttrs: (patch: EditorBlockAttrsPatch) => void
    readonly t: EditorTranslate
}

function ListField({ isOrdered, onApplyBlockAttrs, t }: ListFieldProps): ReactElement {
    return (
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
}

interface CodeFieldProps {
    readonly language: string
    readonly onApplyBlockAttrs: (patch: EditorBlockAttrsPatch) => void
    readonly t: EditorTranslate
}

function CodeField({ language, onApplyBlockAttrs, t }: CodeFieldProps): ReactElement {
    return (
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
}

export interface BlockPropsFieldsProps {
    readonly block: EditorActiveBlock
    readonly onApplyBlockAttrs: (patch: EditorBlockAttrsPatch) => void
    readonly onRequestImage: () => Promise<string | null>
    readonly t: EditorTranslate
}

export function BlockPropsFields({ block, onApplyBlockAttrs, onRequestImage, t }: BlockPropsFieldsProps): ReactElement {
    if (block.headingLevel !== undefined) {
        return <HeadingField headingLevel={block.headingLevel} onApplyBlockAttrs={onApplyBlockAttrs} t={t} />
    }
    if (block.isListOrdered !== undefined) {
        return <ListField isOrdered={block.isListOrdered} onApplyBlockAttrs={onApplyBlockAttrs} t={t} />
    }
    if (block.codeLanguage !== undefined) {
        return <CodeField language={block.codeLanguage} onApplyBlockAttrs={onApplyBlockAttrs} t={t} />
    }
    if (block.image !== undefined) {
        return (
            <BlockImageField
                image={block.image}
                onApplyBlockAttrs={onApplyBlockAttrs}
                onRequestImage={onRequestImage}
                t={t}
            />
        )
    }
    return <p className="text-xs text-muted-foreground">{t('content.editor.block.noProps')}</p>
}
