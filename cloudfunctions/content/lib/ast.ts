/**
 * 小程序静态内容 AST 编译器：把受信任 Markdown 编译为受控节点白名单，供 rich-text 安全渲染。
 * 复用约定：仅输出 p/h2/h3/li/img/a 六类节点，外链与图片仅允许云存储白名单域名。
 * 关键约束：WXML 无 DOM，不使用 DOMPurify；剥离 HTML 标签与控制字符，命中非法链接的媒体节点直接丢弃。
 */
const MAX_LENGTH = 20000
const MAX_NODES = 200
const MAX_TEXT = 4000
const ALLOWED_HOST_SUFFIX = '.tcloudbase.com'

export interface TrustedNode {
    readonly type: 'p' | 'h2' | 'h3' | 'li' | 'img' | 'a'
    readonly text?: string
    readonly src?: string
    readonly href?: string
    readonly alt?: string
}

function cleanText(raw: string): string {
    const stripped = raw.replace(/<[^>]*>/gu, '')
    let result = ''
    for (const char of stripped) {
        const code = char.charCodeAt(0)
        if (code >= 32 && code !== 127) result += char
    }
    return result.trim().slice(0, MAX_TEXT)
}

function isAllowedUrl(url: string): boolean {
    if (url.startsWith('/') && !url.startsWith('//')) return true
    if (!url.startsWith('https://')) return false
    try {
        const host = new URL(url).hostname
        return host.endsWith(ALLOWED_HOST_SUFFIX)
    } catch {
        return false
    }
}

/** 编译为受信任节点白名单：忽略代码块与 HTML 原文，不回显非法链接 */
export function compileMarkdownAst(markdown: string): TrustedNode[] {
    const source = String(markdown || '').slice(0, MAX_LENGTH)
    const nodes: TrustedNode[] = []
    for (const rawLine of source.split('\n')) {
        if (nodes.length >= MAX_NODES) break
        const line = rawLine.trim()
        if (line.length === 0 || line.startsWith('```')) continue

        const image = /^!\[([^\]]*)\]\(([^)\s]+)\)/u.exec(line)
        if (image !== null) {
            const src = image[2] ?? ''
            if (isAllowedUrl(src)) nodes.push({ type: 'img', src, alt: cleanText(image[1] ?? '') })
            continue
        }
        const heading = /^(#{2,3})\s+(.+)$/u.exec(line)
        if (heading !== null) {
            const text = cleanText(heading[2] ?? '')
            if (text.length > 0) nodes.push({ type: heading[1]?.length === 2 ? 'h2' : 'h3', text })
            continue
        }
        const listItem = /^[-*]\s+(.+)$/u.exec(line)
        if (listItem !== null) {
            const text = cleanText(listItem[1] ?? '')
            if (text.length > 0) nodes.push({ type: 'li', text })
            continue
        }
        const link = /\[([^\]]+)\]\(([^)\s]+)\)/u.exec(line)
        if (link !== null) {
            const href = link[2] ?? ''
            const text = cleanText(link[1] ?? '')
            if (isAllowedUrl(href) && text.length > 0) nodes.push({ type: 'a', text, href })
            continue
        }
        const text = cleanText(line)
        if (text.length > 0) nodes.push({ type: 'p', text })
    }
    return nodes
}
