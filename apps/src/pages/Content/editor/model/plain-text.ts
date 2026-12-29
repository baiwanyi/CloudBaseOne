/**
 * 行内 Markdown 纯文本化：剥离强调、链接、图片与行内代码标记，供字数统计与标题导航使用。
 * 复用约定：与 model/inline 的行内语法口径保持一致，只处理行内标记，不处理块级结构。
 * 关键约束：图片不保留替代文本、未成对的标记按原字符保留，避免误删正文。
 */

const ESCAPE_PATTERN = /\\([\\`*_{}[\]()#+\-.!~>])/gu

export const stripInlineMarkdown = (text: string): string =>
    text
        .replace(ESCAPE_PATTERN, '$1')
        .replace(/!\[[^\]]*\]\([^)]*\)/gu, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1')
        .replace(/`([^`]*)`/gu, '$1')
        .replace(/\*\*([^*]+)\*\*/gu, '$1')
        .replace(/__([^_]+)__/gu, '$1')
        .replace(/~~([^~]+)~~/gu, '$1')
        .replace(/\*([^*]+)\*/gu, '$1')
        .replace(/(^|[^A-Za-z0-9])_([^_]+)_(?=[^A-Za-z0-9]|$)/gu, '$1$2')
