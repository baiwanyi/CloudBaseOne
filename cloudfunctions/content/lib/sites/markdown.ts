/**
 * Markdown 转 HTML：使用 unified / remark / rehype 转换，透传正文中的原始 HTML 并校验链接协议。
 * 复用约定：remark-rehype 开启 allowDangerousHtml 以透传编辑器 HTML 块，stringify 同步开启后做字符串级清洗；
 * 关键约束：移除 script 元素与 on* 事件属性；URL 白名单仅允许 http:、https: 与站内相对路径，
 * 拒绝 javascript:、data: 等危险协议。
 */
import rehypeStringify from 'rehype-stringify'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { ContentRequestError } from '../response'

const ATTR_PATTERN = /<(?:a|img|source|iframe|link|script)\b[^>]*?\b(?:href|src)\s*=\s*"([^"]*)"/gi

function isAllowedUrl(url: string): boolean {
    const trimmed = url.trim()
    if (trimmed === '' || trimmed.startsWith('#')) return true
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true
    return /^https?:\/\//i.test(trimmed)
}

/** 字符串级清洗：移除 script 元素与 on* 事件属性，保留其余原始 HTML */
function sanitizeRawHtml(html: string): string {
    return html
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<script\b[^>]*\/?>/gi, '')
        .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
}

/** 将 Markdown 原文转为 HTML（透传 HTML 块并做安全清洗），并拒绝危险协议链接 */
export async function markdownToHtml(markdown: string): Promise<string> {
    const file = await unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(rehypeStringify, { allowDangerousHtml: true })
        .process(markdown)
    const html = sanitizeRawHtml(String(file))
    for (const match of html.matchAll(ATTR_PATTERN)) {
        const url = match[1] ?? ''
        if (!isAllowedUrl(url)) {
            throw new ContentRequestError(400, 'SITE_MARKDOWN_URL_INVALID', '正文包含不允许的链接协议')
        }
    }
    return html
}
