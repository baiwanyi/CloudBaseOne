/**
 * 静态站点模板渲染器：白名单占位符、受限区块与局部模板的纯函数实现。
 * 复用约定：无代码执行、无外部依赖；与模板激活预检共享词法分析与变量白名单。
 * 关键约束：仅 {{{content}}}/{{{bodyHtml}}} 允许原样输出；未知变量、集合、条件与局部模板一律报错。
 */
import type { SitePrecheckReport } from '@packages/contracts'
import { ContentRequestError } from '../response'

const HTML_ESCAPE: Readonly<Record<string, string>> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
}

const SCALAR_VARS = new Set([
    'title', 'excerpt', 'slug', 'publicId', 'url', 'publishedAt', 'updatedAt',
    'canonicalUrl', 'seoDescription', 'ogImage', 'contentUrlBase',
    'site.title', 'site.description', 'site.keywords', 'site.author', 'site.domain', 'site.baseUrl',
    'assetBase', 'footer', 'logo',
    'pagination.pageNumber', 'pagination.nextUrl', 'pagination.prevUrl',
])
const BOOL_VARS = new Set([
    'hasPosts', 'hasPages', 'pagination.hasNext', 'pagination.hasPrev',
])
const EACH_COLLECTIONS = new Set(['posts', 'pages', 'menu'])
const EACH_FIELDS = new Set(['title', 'excerpt', 'url', 'publishedAt', 'slug', 'publicId'])
const RAW_VARS = new Set(['content', 'bodyHtml'])
const MAX_DEPTH = 8
const TOKEN_PATTERN = /\{\{\{\s*([^}]+?)\s*\}\}\}|\{\{\s*([#>/]?[^}]+?)\s*\}\}/g

export interface TemplateContext {
    readonly [key: string]: unknown
}

type Token =
    | { readonly kind: 'text'; readonly text: string }
    | { readonly kind: 'var'; readonly name: string }
    | { readonly kind: 'rawVar'; readonly name: string }
    | { readonly kind: 'eachStart'; readonly name: string }
    | { readonly kind: 'eachEnd' }
    | { readonly kind: 'ifStart'; readonly name: string }
    | { readonly kind: 'ifEnd' }
    | { readonly kind: 'partial'; readonly name: string }

function fail(code: string, message: string): never {
    throw new ContentRequestError(400, code, message)
}

function resolvePartialName(name: string): string {
    return name.endsWith('.html') ? name : `${name}.html`
}

export function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (char) => HTML_ESCAPE[char] ?? char)
}

function readScalar(context: TemplateContext, name: string): string {
    if (name.includes('.')) {
        const [parent, child] = name.split('.')
        const object = context[parent]
        if (object !== null && typeof object === 'object' && !Array.isArray(object)) {
            const value = (object as Record<string, unknown>)[child ?? '']
            return value === null || value === undefined ? '' : escapeHtml(String(value))
        }
        return ''
    }
    const value = context[name]
    return value === null || value === undefined ? '' : escapeHtml(String(value))
}

function readBool(context: TemplateContext, name: string): boolean {
    if (name.includes('.')) {
        const [parent, child] = name.split('.')
        const object = context[parent]
        if (object !== null && typeof object === 'object' && !Array.isArray(object)) {
            return (object as Record<string, unknown>)[child ?? ''] === true
        }
        return false
    }
    return context[name] === true
}

function readArray(context: TemplateContext, name: string): readonly TemplateContext[] {
    const value = context[name]
    if (!Array.isArray(value)) return []
    return value.filter((item): item is TemplateContext => typeof item === 'object' && item !== null && !Array.isArray(item))
}

function tokenize(source: string): Token[] {
    const tokens: Token[] = []
    let cursor = 0
    for (const match of source.matchAll(TOKEN_PATTERN)) {
        const start = match.index ?? 0
        if (start > cursor) tokens.push({ kind: 'text', text: source.slice(cursor, start) })
        const triple = match[1]
        if (triple !== undefined) {
            const name = triple.trim()
            if (!RAW_VARS.has(name)) fail('SITE_TEMPLATE_UNKNOWN_VAR', `模板只允许输出正文原样变量：${name}`)
            tokens.push({ kind: 'rawVar', name })
        } else {
            const inner = (match[2] ?? '').trim()
            if (inner.startsWith('#each ')) {
                const name = inner.slice(6).trim()
                if (!EACH_COLLECTIONS.has(name)) fail('SITE_TEMPLATE_INVALID_BLOCK', `未知循环集合：${name}`)
                tokens.push({ kind: 'eachStart', name })
            } else if (inner.startsWith('#if ')) {
                const name = inner.slice(4).trim()
                if (!BOOL_VARS.has(name)) fail('SITE_TEMPLATE_INVALID_BLOCK', `未知条件变量：${name}`)
                tokens.push({ kind: 'ifStart', name })
            } else if (inner === '/each') {
                tokens.push({ kind: 'eachEnd' })
            } else if (inner === '/if') {
                tokens.push({ kind: 'ifEnd' })
            } else if (inner.startsWith('> ')) {
                const name = inner.slice(2).trim()
                if (!/^partials\/[a-z0-9._/-]+$/i.test(name) || name.includes('..')) {
                    fail('SITE_TEMPLATE_INVALID_BLOCK', `局部模板路径不合法：${name}`)
                }
                tokens.push({ kind: 'partial', name: resolvePartialName(name) })
            } else if (inner.startsWith('#') || inner.startsWith('/')) {
                fail('SITE_TEMPLATE_INVALID_BLOCK', `不支持的区块语法：${inner}`)
            } else if (inner.startsWith('this.')) {
                const field = inner.slice(5).trim()
                if (!EACH_FIELDS.has(field)) fail('SITE_TEMPLATE_UNKNOWN_VAR', `未知列表字段：${inner}`)
                tokens.push({ kind: 'var', name: inner })
            } else if (SCALAR_VARS.has(inner)) {
                tokens.push({ kind: 'var', name: inner })
            } else {
                fail('SITE_TEMPLATE_UNKNOWN_VAR', `未知模板变量：${inner}`)
            }
        }
        cursor = start + match[0].length
    }
    if (cursor < source.length) tokens.push({ kind: 'text', text: source.slice(cursor) })
    return tokens
}

/** 校验 token 流中的块配对与嵌套限制 */
function validateBlocks(tokens: readonly Token[], label: string): void {
    const stack: Token[] = []
    for (const token of tokens) {
        if (token.kind === 'eachStart' || token.kind === 'ifStart') {
            if (stack.length >= MAX_DEPTH) fail('SITE_TEMPLATE_INVALID_BLOCK', `${label} 区块嵌套过深`)
            if (token.kind === 'eachStart' && stack.some((item) => item.kind === 'eachStart')) {
                fail('SITE_TEMPLATE_INVALID_BLOCK', `${label} 禁止嵌套循环`)
            }
            stack.push(token)
        } else if (token.kind === 'eachEnd' || token.kind === 'ifEnd') {
            const top = stack.pop()
            const expected = token.kind === 'eachEnd' ? 'eachStart' : 'ifStart'
            if (top?.kind !== expected) fail('SITE_TEMPLATE_INVALID_BLOCK', `${label} 区块闭合不匹配`)
        }
    }
    if (stack.length > 0) fail('SITE_TEMPLATE_INVALID_BLOCK', `${label} 存在未闭合区块`)
}

/** 词法预检：检查全部模板与局部模板的变量、区块与局部模板引用 */
export function precheckTemplates(templates: Readonly<Record<string, string>>): SitePrecheckReport {
    const checks: SitePrecheckReport['checks'] = []
    for (const [name, source] of Object.entries(templates)) {
        try {
            const tokens = tokenize(source)
            validateBlocks(tokens, name)
            for (const token of tokens) {
                if (token.kind === 'partial' && !templates[token.name]) {
                    fail('SITE_TEMPLATE_INVALID_BLOCK', `${name} 引用了不存在的局部模板：${token.name}`)
                }
            }
            checks.push({ name: `词法校验：${name}`, passed: true, message: '通过' })
        } catch (error) {
            const message = error instanceof Error ? error.message : '未知错误'
            checks.push({ name: `词法校验：${name}`, passed: false, message })
        }
    }
    return { passed: checks.every((check) => check.passed), checks }
}

function renderTokens(
    tokens: readonly Token[],
    context: TemplateContext,
    templates: Readonly<Record<string, string>>,
    depth: number,
): string {
    if (depth > MAX_DEPTH) fail('SITE_TEMPLATE_INVALID_BLOCK', '局部模板或区块递归过深')
    let output = ''
    let index = 0
    while (index < tokens.length) {
        const token = tokens[index]
        if (token.kind === 'text') {
            output += token.text
            index += 1
            continue
        }
        if (token.kind === 'var') {
            output += token.name.startsWith('this.')
                ? readScalar(context, token.name.slice(5))
                : readScalar(context, token.name)
            index += 1
            continue
        }
        if (token.kind === 'rawVar') {
            const value = context[token.name] ?? context['bodyHtml'] ?? ''
            output += typeof value === 'string' ? value : ''
            index += 1
            continue
        }
        if (token.kind === 'partial') {
            const partial = templates[token.name]
            if (partial === undefined) fail('SITE_TEMPLATE_INVALID_BLOCK', `局部模板不存在：${token.name}`)
            output += renderTokens(tokenize(partial), context, templates, depth + 1)
            index += 1
            continue
        }
        if (token.kind === 'eachStart' || token.kind === 'ifStart') {
            const endKind = token.kind === 'eachStart' ? 'eachEnd' : 'ifEnd'
            let level = 1
            let cursor = index + 1
            while (cursor < tokens.length && level > 0) {
                const current = tokens[cursor].kind
                if (current === token.kind) level += 1
                else if (current === endKind) level -= 1
                cursor += 1
            }
            if (level !== 0) fail('SITE_TEMPLATE_INVALID_BLOCK', '区块未闭合')
            const body = tokens.slice(index + 1, cursor - 1)
            if (token.kind === 'ifStart') {
                if (readBool(context, token.name)) output += renderTokens(body, context, templates, depth + 1)
            } else {
                for (const item of readArray(context, token.name)) {
                    output += renderTokens(body, item, templates, depth + 1)
                }
            }
            index = cursor
            continue
        }
        index += 1
    }
    return output
}

/** 渲染单页模板：变量白名单校验与转义在 tokenize 阶段完成 */
export function renderTemplate(
    source: string,
    context: TemplateContext,
    templates: Readonly<Record<string, string>> = {},
): string {
    const tokens = tokenize(source)
    validateBlocks(tokens, '模板')
    return renderTokens(tokens, context, templates, 0)
}
