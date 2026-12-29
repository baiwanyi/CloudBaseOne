/**
 * 行内 Markdown 渲染：把块内文本的行内语法转换为 React 节点，不拼接 HTML 字符串。
 * 复用约定：各块组件的展示态统一调用本函数，支持代码、粗体、斜体、删除线、链接、图片与软换行。
 * 关键约束：链接与图片仅接受 http(s)、mailto 与站内相对地址，其余按普通文本输出；未闭合标记按字面保留。
 */

import type { ReactNode } from 'react'

const ESCAPABLE_CHARS = '\\`*_{}[]()#+-.!~>'
const EXTERNAL_LINK_PATTERN = /^(?:https?:)?\/\//iu
const WORD_CHAR_PATTERN = /[\p{L}\p{N}]/u
const URL_SCHEME_PATTERN = /^([a-z][a-z0-9+.-]*):/iu

const INLINE_CODE_CLASS = 'rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]'
const LINK_CLASS = 'text-primary underline underline-offset-4 hover:text-primary/80'

interface ParsedLink {
    readonly label: string
    readonly url: string
    readonly nextIndex: number
}

interface ParsedEmphasis {
    readonly kind: 'strong' | 'em' | 'del'
    readonly content: string
    readonly nextIndex: number
}

const isSafeUrl = (url: string): boolean => {
    const trimmed = url.trim()
    if (trimmed.length === 0) return false
    const scheme = URL_SCHEME_PATTERN.exec(trimmed)
    if (scheme === null) return true
    const name = (scheme[1] ?? '').toLowerCase()
    return name === 'http' || name === 'https' || name === 'mailto'
}

const parseLink = (text: string, start: number): ParsedLink | null => {
    if (text[start] !== '[') return null
    let cursor = start + 1
    let label = ''
    while (cursor < text.length) {
        const char = text[cursor] ?? ''
        if (char === '\\' && cursor + 1 < text.length) {
            label += text[cursor + 1] ?? ''
            cursor += 2
            continue
        }
        if (char === ']') break
        if (char === '[') return null
        label += char
        cursor += 1
    }
    if (cursor >= text.length || text[cursor] !== ']') return null
    if (text[cursor + 1] !== '(') return null
    const close = text.indexOf(')', cursor + 2)
    if (close === -1) return null
    const url = text.slice(cursor + 2, close).trim()
    if (url.length === 0 || /\s/u.test(url)) return null
    return { label, url, nextIndex: close + 1 }
}

const parseEmphasis = (text: string, start: number): ParsedEmphasis | null => {
    const char = text[start] ?? ''
    if (char === '*' || char === '_') {
        if (char === '_' && start > 0 && WORD_CHAR_PATTERN.test(text[start - 1] ?? '')) return null
        const isDouble = text[start + 1] === char
        const marker = isDouble ? char + char : char
        const from = start + marker.length
        if (from >= text.length) return null
        const end = text.indexOf(marker, from)
        if (end === -1 || end === from) return null
        if (char === '_' && WORD_CHAR_PATTERN.test(text[end + marker.length] ?? '')) return null
        const content = text.slice(from, end)
        if (content.trim().length === 0) return null
        return { kind: isDouble ? 'strong' : 'em', content, nextIndex: end + marker.length }
    }
    if (char === '~' && text[start + 1] === '~') {
        const end = text.indexOf('~~', start + 2)
        if (end === -1 || end === start + 2) return null
        return { kind: 'del', content: text.slice(start + 2, end), nextIndex: end + 2 }
    }
    return null
}

const renderSegment = (text: string, keyPrefix: string, depth: number): ReactNode[] => {
    if (depth > 8) return [text]
    const nodes: ReactNode[] = []
    let buffer = ''
    let index = 0
    const flush = (): void => {
        if (buffer.length > 0) {
            nodes.push(buffer)
            buffer = ''
        }
    }
    while (index < text.length) {
        const char = text[index] ?? ''
        if (char === '\n') {
            flush()
            nodes.push(<br key={`${keyPrefix}-br-${index}`} />)
            index += 1
            continue
        }
        if (char === '\\' && index + 1 < text.length && ESCAPABLE_CHARS.includes(text[index + 1] ?? '')) {
            buffer += text[index + 1] ?? ''
            index += 2
            continue
        }
        if (char === '`') {
            const end = text.indexOf('`', index + 1)
            if (end > index + 1) {
                flush()
                nodes.push(
                    <code key={`${keyPrefix}-code-${index}`} className={INLINE_CODE_CLASS}>
                        {text.slice(index + 1, end)}
                    </code>,
                )
                index = end + 1
                continue
            }
        }
        if (char === '!' && text[index + 1] === '[') {
            const image = parseLink(text, index + 1)
            if (image !== null) {
                flush()
                if (isSafeUrl(image.url)) {
                    nodes.push(
                        <img
                            key={`${keyPrefix}-img-${index}`}
                            src={image.url}
                            alt={image.label}
                            className="inline-block max-h-6 max-w-full rounded align-text-bottom"
                        />,
                    )
                } else {
                    buffer += text.slice(index, image.nextIndex)
                }
                index = image.nextIndex
                continue
            }
        }
        if (char === '[') {
            const link = parseLink(text, index)
            if (link !== null) {
                flush()
                if (isSafeUrl(link.url)) {
                    const isExternal = EXTERNAL_LINK_PATTERN.test(link.url.trim())
                    nodes.push(
                        <a
                            key={`${keyPrefix}-a-${index}`}
                            href={link.url}
                            className={LINK_CLASS}
                            {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                        >
                            {renderSegment(link.label, `${keyPrefix}-a-${index}`, depth + 1)}
                        </a>,
                    )
                } else {
                    buffer += text.slice(index, link.nextIndex)
                }
                index = link.nextIndex
                continue
            }
        }
        if (char === '*' || char === '_' || char === '~') {
            const emphasis = parseEmphasis(text, index)
            if (emphasis !== null) {
                flush()
                const children = renderSegment(emphasis.content, `${keyPrefix}-${emphasis.kind}-${index}`, depth + 1)
                if (emphasis.kind === 'strong') {
                    nodes.push(<strong key={`${keyPrefix}-strong-${index}`}>{children}</strong>)
                } else if (emphasis.kind === 'em') {
                    nodes.push(<em key={`${keyPrefix}-em-${index}`}>{children}</em>)
                } else {
                    nodes.push(<del key={`${keyPrefix}-del-${index}`}>{children}</del>)
                }
                index = emphasis.nextIndex
                continue
            }
        }
        buffer += char
        index += 1
    }
    flush()
    return nodes
}

/** 将块内文本渲染为行内 React 节点；keyPrefix 用于同一页面多块实例间区分 key */
export const renderInlineMarkdown = (text: string, keyPrefix = 'md'): ReactNode[] =>
    renderSegment(text, keyPrefix, 0)
