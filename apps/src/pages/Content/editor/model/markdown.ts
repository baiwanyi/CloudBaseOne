/**
 * 块编辑器 Markdown 编解码：在块文档与持久化的 Markdown 正文字符串之间往返。
 * 复用约定：只处理本编辑器支持的块语法，未识别的顶层结构整体收进 raw 块并保留原文；
 * 解析结果交给 commands 的 reducer 管理，序列化结果直接写入既有 content 字段，不改变后端契约。
 * 关键约束：未编辑块原样回写 raw，避免整篇重排；空块不参与序列化，防止保存出无意义标记。
 */

import { createBlockId } from './ids'
import type {
    Block,
    BlockDocument,
    CodeBlock,
    DividerBlock,
    HeadingBlock,
    HeadingLevel,
    ImageBlock,
    InsertableBlockType,
    ListBlock,
    ParagraphBlock,
    QuoteBlock,
    RawBlock,
} from './types'

const FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})(.*)$/u
const HEADING_PATTERN = /^ {0,3}(#{1,6})[ \t]+(.*)$/u
const DIVIDER_PATTERN = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/u
const UNORDERED_ITEM_PATTERN = /^ {0,3}[-+*][ \t]+(.*)$/u
const ORDERED_ITEM_PATTERN = /^ {0,3}\d{1,9}[.)][ \t]+(.*)$/u
const QUOTE_LINE_PATTERN = /^ {0,3}> ?(.*)$/u
const IMAGE_PATTERN = /^[ \t]*!\[([^\]]*)\]\(([^\s()]+)\)[ \t]*$/u
const INDENTED_LINE_PATTERN = /^[ \t]+\S/u
const TABLE_LINE_PATTERN = /^[ \t]*\|/u
const HTML_LINE_PATTERN = /^ {0,3}<[A-Za-z!/][^>]*>/u
const NESTED_QUOTE_PATTERN = /^[ \t]*>/u
const BLANK_LINE_PATTERN = /^[ \t]*$/u

const isBlankLine = (line: string): boolean => BLANK_LINE_PATTERN.test(line)

const isBlockStart = (line: string): boolean =>
    FENCE_PATTERN.test(line) ||
    HEADING_PATTERN.test(line) ||
    DIVIDER_PATTERN.test(line) ||
    UNORDERED_ITEM_PATTERN.test(line) ||
    ORDERED_ITEM_PATTERN.test(line) ||
    QUOTE_LINE_PATTERN.test(line) ||
    IMAGE_PATTERN.test(line) ||
    TABLE_LINE_PATTERN.test(line) ||
    HTML_LINE_PATTERN.test(line)

/** 代码围栏长度：必须长于内容中最长的连续反引号 */
const resolveFence = (code: string): string => {
    let longest = 0
    for (const match of code.matchAll(/`+/gu)) {
        longest = Math.max(longest, match[0].length)
    }
    return '`'.repeat(Math.max(3, longest + 1))
}

const escapeImageAlt = (alt: string): string => alt.replace(/[[\]\\]/gu, '\\$&')

const formatImageUrl = (url: string): string => {
    const trimmed = url.trim()
    return /[\s()]/u.test(trimmed) ? `<${trimmed}>` : trimmed
}

/** 单个块序列化为完整 Markdown 片段 */
export const serializeBlock = (block: Block): string => {
    switch (block.type) {
        case 'heading':
            return `${'#'.repeat(block.level)} ${block.text}`
        case 'paragraph':
            return block.text
        case 'list': {
            const items = block.items
            return items.map((item, index) => `${block.ordered ? `${index + 1}.` : '-'} ${item}`).join('\n')
        }
        case 'quote':
            return block.text
                .split('\n')
                .map((line) => (line.length === 0 ? '>' : `> ${line}`))
                .join('\n')
        case 'code': {
            const fence = resolveFence(block.code)
            return `${fence}${block.language}\n${block.code}\n${fence}`
        }
        case 'image':
            return `![${escapeImageAlt(block.alt)}](${formatImageUrl(block.url)})`
        case 'divider':
            return '---'
        case 'raw':
            return block.markdown
    }
}

/** 空块：保存时跳过，避免把占位段落写成空内容 */
export const isBlankBlock = (block: Block): boolean => {
    switch (block.type) {
        case 'heading':
        case 'paragraph':
        case 'quote':
            return block.text.trim().length === 0
        case 'list':
            return block.items.every((item) => item.trim().length === 0)
        case 'code':
            return block.code.trim().length === 0
        case 'image':
            return block.url.trim().length === 0
        case 'divider':
            return false
        case 'raw':
            return block.markdown.trim().length === 0
    }
}

/** 文档序列化：按块顺序拼接，块之间空一行 */
export const serializeDocument = (doc: BlockDocument): string =>
    doc.blocks
        .filter((block) => !isBlankBlock(block))
        .map((block) => serializeBlock(block))
        .join('\n\n')

/** 用块内容重新生成 raw，保证结构字段与原文一致 */
export const normalizeBlock = <T extends Block>(block: T): T => ({
    ...block,
    raw: serializeBlock(block),
})

/** 空段落：文档与删除操作的占位块 */
export const createEmptyParagraph = (createId: (() => string) = createBlockId): ParagraphBlock => ({
    id: createId(),
    type: 'paragraph',
    text: '',
    raw: '',
})

/** 按类型创建内容为空的块，raw 由调用方 normalize 后补全 */
export const createBlock = (
    type: InsertableBlockType,
    createId: (() => string) = createBlockId,
): Block => {
    switch (type) {
        case 'heading':
            return { id: createId(), type: 'heading', level: 2, text: '', raw: '' }
        case 'paragraph':
            return createEmptyParagraph(createId)
        case 'list':
            return { id: createId(), type: 'list', ordered: false, items: [''], raw: '' }
        case 'quote':
            return { id: createId(), type: 'quote', text: '', raw: '' }
        case 'code':
            return { id: createId(), type: 'code', language: 'text', code: '', raw: '' }
        case 'image':
            return { id: createId(), type: 'image', url: '', alt: '', raw: '' }
        case 'divider':
            return { id: createId(), type: 'divider', raw: '---' }
    }
}

const readFenceBlock = (
    lines: readonly string[],
    start: number,
    createId: () => string,
): { block: CodeBlock; next: number } => {
    const line = lines[start] ?? ''
    const match = FENCE_PATTERN.exec(line) ?? ['']
    const marker = match[1] ?? '```'
    const fenceChar = marker.charAt(0)
    const closePattern = new RegExp(`^ {0,3}${fenceChar}{${marker.length},}[ \\t]*$`, 'u')
    let cursor = start + 1
    while (cursor < lines.length && !closePattern.test(lines[cursor] ?? '')) {
        cursor += 1
    }
    const isClosed = cursor < lines.length
    const contentEnd = isClosed ? cursor : lines.length
    const code = lines.slice(start + 1, contentEnd).join('\n')
    const raw = lines.slice(start, isClosed ? cursor + 1 : lines.length).join('\n')
    return {
        block: {
            id: createId(),
            type: 'code',
            language: (match[2] ?? '').trim(),
            code,
            raw,
        },
        next: isClosed ? cursor + 1 : lines.length,
    }
}

const readHeadingBlock = (line: string, createId: () => string): HeadingBlock => {
    const match = HEADING_PATTERN.exec(line) ?? ['']
    const level = Math.min(Math.max((match[1] ?? '#').length, 1), 6) as HeadingLevel
    const text = (match[2] ?? '').replace(/[ \t]+#+[ \t]*$/u, '').trim()
    return { id: createId(), type: 'heading', level, text, raw: line }
}

const readListBlock = (
    lines: readonly string[],
    start: number,
    createId: () => string,
): { block: Block; next: number } => {
    const first = lines[start] ?? ''
    const isOrdered = ORDERED_ITEM_PATTERN.test(first) && !UNORDERED_ITEM_PATTERN.test(first)
    const items: string[] = []
    let isStructured = true
    let cursor = start
    while (cursor < lines.length) {
        const line = lines[cursor] ?? ''
        if (isBlankLine(line)) break
        if (INDENTED_LINE_PATTERN.test(line)) {
            isStructured = false
            cursor += 1
            continue
        }
        const unordered = UNORDERED_ITEM_PATTERN.exec(line)
        const ordered = ORDERED_ITEM_PATTERN.exec(line)
        if (unordered === null && ordered === null) break
        if (isOrdered) {
            if (ordered === null) {
                isStructured = false
            } else {
                items.push(ordered[1] ?? '')
            }
        } else if (unordered === null) {
            isStructured = false
        } else {
            items.push(unordered[1] ?? '')
        }
        cursor += 1
    }
    const raw = lines.slice(start, cursor).join('\n')
    if (!isStructured || items.length === 0) {
        const rawBlock: RawBlock = { id: createId(), type: 'raw', markdown: raw, raw }
        return { block: rawBlock, next: cursor }
    }
    const listBlock: ListBlock = { id: createId(), type: 'list', ordered: isOrdered, items, raw }
    return { block: listBlock, next: cursor }
}

const readQuoteBlock = (
    lines: readonly string[],
    start: number,
    createId: () => string,
): { block: Block; next: number } => {
    const contentLines: string[] = []
    let isStructured = true
    let cursor = start
    while (cursor < lines.length) {
        const match = QUOTE_LINE_PATTERN.exec(lines[cursor] ?? '')
        if (match === null) break
        const content = match[1] ?? ''
        if (NESTED_QUOTE_PATTERN.test(content)) isStructured = false
        contentLines.push(content)
        cursor += 1
    }
    const raw = lines.slice(start, cursor).join('\n')
    if (!isStructured) {
        const rawBlock: RawBlock = { id: createId(), type: 'raw', markdown: raw, raw }
        return { block: rawBlock, next: cursor }
    }
    const quoteBlock: QuoteBlock = { id: createId(), type: 'quote', text: contentLines.join('\n'), raw }
    return { block: quoteBlock, next: cursor }
}

const readRawRegion = (
    lines: readonly string[],
    start: number,
    createId: () => string,
): { block: RawBlock; next: number } => {
    let cursor = start
    while (cursor < lines.length && !isBlankLine(lines[cursor] ?? '')) {
        cursor += 1
    }
    const raw = lines.slice(start, cursor).join('\n')
    return { block: { id: createId(), type: 'raw', markdown: raw, raw }, next: cursor }
}

/**
 * 解析 Markdown 正文为块列表。
 * 支持标题、段落、简单列表、引用、围栏代码、独占一行的图片、分隔线；
 * 表格、HTML、嵌套结构等其余顶层内容收进 raw 块原样保留。空字符串返回空数组。
 */
export const parseMarkdown = (
    markdown: string,
    createId: (() => string) = createBlockId,
): Block[] => {
    const lines = markdown.replace(/\r\n?/gu, '\n').split('\n')
    const blocks: Block[] = []
    let index = 0
    while (index < lines.length) {
        const line = lines[index] ?? ''
        if (isBlankLine(line)) {
            index += 1
            continue
        }
        if (FENCE_PATTERN.test(line)) {
            const { block, next } = readFenceBlock(lines, index, createId)
            blocks.push(block)
            index = next
            continue
        }
        if (HEADING_PATTERN.test(line)) {
            blocks.push(readHeadingBlock(line, createId))
            index += 1
            continue
        }
        if (DIVIDER_PATTERN.test(line)) {
            const divider: DividerBlock = { id: createId(), type: 'divider', raw: line }
            blocks.push(divider)
            index += 1
            continue
        }
        if (UNORDERED_ITEM_PATTERN.test(line) || ORDERED_ITEM_PATTERN.test(line)) {
            const { block, next } = readListBlock(lines, index, createId)
            blocks.push(block)
            index = next
            continue
        }
        if (QUOTE_LINE_PATTERN.test(line)) {
            const { block, next } = readQuoteBlock(lines, index, createId)
            blocks.push(block)
            index = next
            continue
        }
        const image = IMAGE_PATTERN.exec(line)
        if (image !== null) {
            const imageBlock: ImageBlock = {
                id: createId(),
                type: 'image',
                alt: image[1] ?? '',
                url: image[2] ?? '',
                raw: line.trim(),
            }
            blocks.push(imageBlock)
            index += 1
            continue
        }
        if (TABLE_LINE_PATTERN.test(line) || HTML_LINE_PATTERN.test(line)) {
            const { block, next } = readRawRegion(lines, index, createId)
            blocks.push(block)
            index = next
            continue
        }
        const start = index
        index += 1
        while (index < lines.length) {
            const current = lines[index] ?? ''
            if (isBlankLine(current) || isBlockStart(current)) break
            index += 1
        }
        const raw = lines.slice(start, index).join('\n')
        const paragraph: ParagraphBlock = { id: createId(), type: 'paragraph', text: raw, raw }
        blocks.push(paragraph)
    }
    return blocks
}
