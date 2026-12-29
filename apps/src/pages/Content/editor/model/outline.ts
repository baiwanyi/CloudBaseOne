/**
 * 标题大纲：从块文档提取二至四级非空标题，供右侧标题导航渲染与跳转。
 * 复用约定：标题文本经 stripInlineMarkdown 纯文本化，条目只带 blockId 与级别，不依赖 DOM 位置。
 * 关键约束：与原文编辑器一致，仅收录顶层二至四级标题，空标题不进入导航，顺序与文档一致。
 */
import { stripInlineMarkdown } from './plain-text'
import type { BlockDocument, HeadingLevel } from './types'

export interface OutlineItem {
    readonly blockId: string
    readonly level: HeadingLevel
    readonly text: string
}

const MIN_OUTLINE_LEVEL = 2
const MAX_OUTLINE_LEVEL = 4

export const collectOutlineItems = (doc: BlockDocument): OutlineItem[] => {
    const items: OutlineItem[] = []
    for (const block of doc.blocks) {
        if (block.type !== 'heading') continue
        if (block.level < MIN_OUTLINE_LEVEL || block.level > MAX_OUTLINE_LEVEL) continue
        const text = stripInlineMarkdown(block.text).trim()
        if (text.length === 0) continue
        items.push({ blockId: block.id, level: block.level, text })
    }
    return items
}
