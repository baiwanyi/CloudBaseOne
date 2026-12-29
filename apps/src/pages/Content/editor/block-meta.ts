/**
 * 块类型元信息：集中声明各块类型的文案键与图标，并提供插入菜单的分组清单。
 * 复用约定：设置面板、插入菜单与块标签统一从这里取展示信息，文案键对应 public/locales 字典。
 * 关键约束：raw 块只承载存量原文，不出现在插入菜单中。
 */
import { IconAlignLeft, IconCode, IconFileText, IconH2, IconList, IconMinus, IconPhoto, IconQuote } from '@tabler/icons-react'
import type { BlockType, InsertableBlockType } from './model/types'
import type { TablerIcon } from '@tabler/icons-react'

export interface BlockMeta {
    readonly labelKey: string
    readonly descriptionKey: string
    readonly icon: TablerIcon
}

export const BLOCK_META: Readonly<Record<BlockType, BlockMeta>> = {
    heading: {
        labelKey: 'content.editor.blockType.heading',
        descriptionKey: 'content.editor.blockDesc.heading',
        icon: IconH2,
    },
    paragraph: {
        labelKey: 'content.editor.blockType.paragraph',
        descriptionKey: 'content.editor.blockDesc.paragraph',
        icon: IconAlignLeft,
    },
    list: {
        labelKey: 'content.editor.blockType.list',
        descriptionKey: 'content.editor.blockDesc.list',
        icon: IconList,
    },
    quote: {
        labelKey: 'content.editor.blockType.quote',
        descriptionKey: 'content.editor.blockDesc.quote',
        icon: IconQuote,
    },
    code: {
        labelKey: 'content.editor.blockType.code',
        descriptionKey: 'content.editor.blockDesc.code',
        icon: IconCode,
    },
    image: {
        labelKey: 'content.editor.blockType.image',
        descriptionKey: 'content.editor.blockDesc.image',
        icon: IconPhoto,
    },
    divider: {
        labelKey: 'content.editor.blockType.divider',
        descriptionKey: 'content.editor.blockDesc.divider',
        icon: IconMinus,
    },
    raw: {
        labelKey: 'content.editor.blockType.raw',
        descriptionKey: 'content.editor.blockDesc.raw',
        icon: IconFileText,
    },
}

export interface InsertGroup {
    readonly labelKey: string
    readonly types: readonly InsertableBlockType[]
}

export const INSERT_GROUPS: readonly InsertGroup[] = [
    {
        labelKey: 'content.editor.inserter.groupBasic',
        types: ['paragraph', 'heading', 'list', 'quote', 'code', 'divider'],
    },
    {
        labelKey: 'content.editor.inserter.groupMedia',
        types: ['image'],
    },
]
