/**
 * Markdown 转 HTML：使用与编辑器同栈的 unified / remark / rehype 转换，并校验链接协议。
 * 复用约定： remark-rehype 默认 allowDangerousHtml=false 不输出原始 HTML；URL 白名单在输出后逐项校验。
 * 关键约束：仅允许 http:、https: 与站内相对路径，拒绝 javascript:、data: 等危险协议。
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

/** 将 Markdown 原文转为 HTML，并拒绝危险协议链接 */
export async function markdownToHtml(markdown: string): Promise<string> {
    const file = await unified()
        .use(remarkParse)
        .use(remarkGfm)
        .use(remarkRehype, { allowDangerousHtml: false })
        .use(rehypeStringify)
        .process(markdown)
    const html = String(file)
    for (const match of html.matchAll(ATTR_PATTERN)) {
        const url = match[1] ?? ''
        if (!isAllowedUrl(url)) {
            throw new ContentRequestError(400, 'SITE_MARKDOWN_URL_INVALID', '正文包含不允许的链接协议')
        }
    }
    return html
}
