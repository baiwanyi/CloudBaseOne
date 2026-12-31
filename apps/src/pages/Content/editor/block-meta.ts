/**
 * 块类型元信息：集中声明编辑器顶层块类型对应的文案键与图标。
 * 复用约定：块属性面板与无障碍播报统一从这里取展示信息，文案键对应 public/locales 字典。
 * 关键约束：按 ProseMirror 顶层节点类型名匹配；未知类型回落到「其他」文案，不抛错。
 */
import {
    IconAlignLeft,
    IconCode,
    IconFileText,
    IconH2,
    IconList,
    IconMinus,
    IconPhoto,
    IconQuote,
    IconTable,
} from '@tabler/icons-react'
import type { TablerIcon } from '@tabler/icons-react'

export interface BlockMeta {
    readonly labelKey: string
    readonly descriptionKey: string
    readonly icon: TablerIcon
}

const PARAGRAPH_META: BlockMeta = {
    labelKey: 'content.editor.blockType.paragraph',
    descriptionKey: 'content.editor.blockDesc.paragraph',
    icon: IconAlignLeft,
}

const LIST_META: BlockMeta = {
    labelKey: 'content.editor.blockType.list',
    descriptionKey: 'content.editor.blockDesc.list',
    icon: IconList,
}

const DIVIDER_META: BlockMeta = {
    labelKey: 'content.editor.blockType.divider',
    descriptionKey: 'content.editor.blockDesc.divider',
    icon: IconMinus,
}

const BLOCK_META_BY_TYPE: Readonly<Record<string, BlockMeta>> = {
    paragraph: PARAGRAPH_META,
    heading: {
        labelKey: 'content.editor.blockType.heading',
        descriptionKey: 'content.editor.blockDesc.heading',
        icon: IconH2,
    },
    bulletList: LIST_META,
    orderedList: LIST_META,
    taskList: LIST_META,
    blockquote: {
        labelKey: 'content.editor.blockType.quote',
        descriptionKey: 'content.editor.blockDesc.quote',
        icon: IconQuote,
    },
    codeBlock: {
        labelKey: 'content.editor.blockType.code',
        descriptionKey: 'content.editor.blockDesc.code',
        icon: IconCode,
    },
    image: {
        labelKey: 'content.editor.blockType.image',
        descriptionKey: 'content.editor.blockDesc.image',
        icon: IconPhoto,
    },
    table: {
        labelKey: 'content.editor.blockType.table',
        descriptionKey: 'content.editor.blockDesc.table',
        icon: IconTable,
    },
    horizontalRule: DIVIDER_META,
}

const FALLBACK_BLOCK_META: BlockMeta = {
    labelKey: 'content.editor.blockType.other',
    descriptionKey: 'content.editor.blockDesc.other',
    icon: IconFileText,
}

/** 按顶层节点类型名读取展示元信息：未知类型统一回落到「其他」 */
export const readBlockMeta = (type: string): BlockMeta => BLOCK_META_BY_TYPE[type] ?? FALLBACK_BLOCK_META
