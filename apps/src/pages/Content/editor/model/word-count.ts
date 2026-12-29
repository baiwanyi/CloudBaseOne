/**
 * 字数统计：按原 Markdown 编辑器口径统计块文档正文的去空白字符数（含标点，不含行内标记）。
 * 复用约定：文本类块先经 stripInlineMarkdown 纯文本化，列表逐项统计，代码块与原文块按原文统计。
 * 关键约束：只遍历块模型不读 DOM；图片与分隔线不计数，口径变更需同步测试。
 */
import { stripInlineMarkdown } from './plain-text'
import type { Block, BlockDocument } from './types'

const countChars = (text: string): number => text.replace(/\s/gu, '').length

const countBlockChars = (block: Block): number => {
    switch (block.type) {
        case 'heading':
        case 'paragraph':
        case 'quote':
            return countChars(stripInlineMarkdown(block.text))
        case 'list':
            return block.items.reduce((total, item) => total + countChars(stripInlineMarkdown(item)), 0)
        case 'code':
            return countChars(block.code)
        case 'raw':
            return countChars(block.markdown)
        case 'image':
        case 'divider':
            return 0
    }
}

export const countDocumentChars = (doc: BlockDocument): number => {
    let total = 0
    for (const block of doc.blocks) {
        total += countBlockChars(block)
    }
    return total
}
