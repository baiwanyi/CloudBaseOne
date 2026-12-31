/**
 * 内容预览服务：用站点当前激活模板（或未激活时 default_template 配置指定的兜底模板）渲染编辑器中的标题与 Markdown 正文。
 * 复用约定：站点/模板读取复用 site-service，页面清单上下文复用 generator 的 buildContentContext 与 renderPageHtml；
 * 模板主样式与字体内联至 HTML，其余资源地址转为公开桶的绝对地址。
 * 关键约束：只读渲染，不写站点对象、不登记内容关联；优先站点激活模板，未激活时按 default_template 配置（默认 qingzhou）
 * 匹配同名模板兜底，均不可用时回退内置预览模板；草稿 slug 不满足 URL 规则时页面路径回退占位路径；
 * 预览 iframe 继承后台 CSP 且为 opaque origin，样式与字体必须内联以避免外链被 CSP/CORS 拦截。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import type { ContentPreviewFields, ContentPreviewResult, SiteItem, SiteTemplateItem } from '@packages/contracts'
import { DEFAULT_TEMPLATE_OPTION_KEY } from '@packages/contracts'
import { buildContentContext, isValidPostSlug, resolvePostPath, type PublishedPost } from './generator'
import { escapeHtml } from './html-renderer'
import { markdownToHtml } from './markdown'
import {
    getActiveTemplate,
    getSite,
    loadTemplatePackage,
    renderPageHtml,
    toTemplate,
    applySystemSettingFallbacks,
    type SiteDeps,
} from './site-service'
import type { PackageFile } from './package-guard'
import { ContentRequestError } from '../response'

/** 预览内容使用的占位 publicId：不落库，仅用于模板上下文与路径拼接 */
const PREVIEW_PUBLIC_ID = 'preview'

/** default_template 配置缺失时的默认渲染模板名称，与 SYSTEM_OPTION_DEFINITIONS 的默认值一致 */
const DEFAULT_WEBSITE_TEMPLATE = 'qingzhou'

/** 模板主样式资源路径、HTML 外链标签与 CSS 相对字体路径匹配式 */
const TEMPLATE_STYLE_ASSET = 'assets/style.css'
const STYLE_LINK_PATTERN = /<link\b[^>]*\brel=["']stylesheet["'][^>]*\bhref=["'][^"']*style\.css["'][^>]*\/?>/i
const CSS_FONT_URL_PATTERN = /url\(\s*["']?(?:\.\/)?(fonts\/[^"')]+)["']?\s*\)/gi

/** 预览页面路径：页面固定 /p/id；文章按站点 postPath 规则生成，非法 slug 回退占位路径 */
function resolvePreviewPath(contentType: 'post' | 'page', slug: string, publicId: string, site: SiteItem): string {
    if (contentType === 'page') return `/p/${publicId}`
    if (site.settings.postPath === '/article/{publicId}') return `/article/${publicId}`
    if (!isValidPostSlug(slug)) return '/preview'
    return resolvePostPath(slug, publicId, site.settings).path
}

/** 解析模板资源的公开访问基址：将 /theme/{templateId}/ 前缀替换为公开桶绝对地址 */
function resolvePreviewAssetBase(deps: SiteDeps, template: SiteTemplateItem): string {
    const marker = `/theme/${template.id}/`
    const probe = deps.storage.publicUrl(`theme/${template.id}/__preview__`)
    const markerIndex = probe.indexOf(marker)
    return markerIndex >= 0 ? `${probe.slice(0, markerIndex)}${marker}` : marker
}

/** 将模板主样式与相对字体内联到预览 HTML，避免 sandbox iframe 的 CSP/CORS 拦截与外部请求等待 */
function inlineTemplateStyle(html: string, assets: readonly PackageFile[]): string {
    const style = assets.find((asset) => asset.path === TEMPLATE_STYLE_ASSET)
    if (style === undefined) return html
    const assetsByPath = new Map(assets.map((asset) => [asset.path, asset.data]))
    const css = new TextDecoder()
        .decode(style.data)
        .replace(CSS_FONT_URL_PATTERN, (full, fontPath: string) => {
            const data = assetsByPath.get(`assets/${fontPath}`)
            return data === undefined ? full : `url("data:font/woff2;base64,${Buffer.from(data).toString('base64')}")`
        })
        .replace(/<\/style/gi, '<\\/style')
    return html.replace(STYLE_LINK_PATTERN, `<style>${css}</style>`)
}

/** 内置预览模板：无站点/激活模板时的兜底页面，仅承载标题、发布时间占位与正文 */
function renderBuiltinPreview(post: PublishedPost, bodyHtml: string): string {
    const title = escapeHtml(post.title === '' ? '未命名内容' : post.title)
    const meta = post.publishedAt === null ? '' : `<p class="meta">${escapeHtml(post.publishedAt.slice(0, 10))}</p>`
    return [
        '<!DOCTYPE html>',
        '<html lang="zh-CN">',
        '<head>',
        '<meta charset="utf-8" />',
        '<meta name="viewport" content="width=device-width, initial-scale=1" />',
        `<title>${title}</title>`,
        '<style>',
        'body{margin:0;background:#f4f4f5;color:#18181b;font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}',
        'main{max-width:720px;margin:0 auto;padding:48px 24px;background:#fff;min-height:100vh}',
        'h1{margin:0 0 12px;font-size:28px;line-height:1.3}',
        'p.meta{margin:0 0 32px;font-size:13px;color:#71717a}',
        'article{font-size:16px;line-height:1.8}',
        'article img{max-width:100%}',
        'article pre{overflow:auto;padding:12px;border-radius:8px;background:#f4f4f5}',
        'article code{padding:2px 6px;border-radius:4px;background:#f4f4f5}',
        'article blockquote{margin:0;padding:4px 16px;border-left:3px solid #d4d4d8;color:#52525b}',
        '</style>',
        '</head>',
        '<body>',
        `<main><article><h1>${title}</h1>${meta}<div>${bodyHtml}</div></article></main>`,
        '</body>',
        '</html>',
    ].join('\n')
}

/** 按模板渲染：模板读取、上下文组装与 HTML 输出的公共流程（正文 HTML 由 renderPageHtml 生成） */
async function renderWithTemplate(
    deps: SiteDeps,
    tenantId: number,
    site: SiteItem,
    template: SiteTemplateItem,
    contentType: 'post' | 'page',
    post: PublishedPost,
    slug: string,
): Promise<ContentPreviewResult> {
    const templateFile = template.manifest.pages[contentType]
    if (templateFile === undefined) {
        throw new ContentRequestError(
            400,
            'SITE_TEMPLATE_PAGE_MISSING',
            `当前模板缺少${contentType === 'page' ? '页面' : '文章'}模板`,
        )
    }
    const path = resolvePreviewPath(contentType, slug, PREVIEW_PUBLIC_ID, site)
    const assetBase = resolvePreviewAssetBase(deps, template)
    const baseUrl = site.domain === null || site.domain === '' ? '' : `https://${site.domain}`
    const settings = await applySystemSettingFallbacks(deps, tenantId, site.settings)
    const siteVars = {
        title: settings.title === undefined || settings.title === '' ? site.name : settings.title,
        description: settings.description ?? '',
        keywords: settings.keywords ?? '',
        author: settings.author ?? '',
        domain: site.domain ?? '',
        baseUrl,
        assetBase,
        menu: settings.menu ?? [],
        footer: settings.footer ?? '',
        logo: settings.logo ?? '',
    }
    const common = { site: siteVars, assetBase, posts: [], pages: [], hasPosts: false, hasPages: false }
    const context = buildContentContext(common, post, path, settings, baseUrl)
    const pkg = await loadTemplatePackage(deps, template)
    const html = await renderPageHtml(
        {
            path,
            objectKey: 'preview',
            templateFile,
            source: 'generated',
            contentId: null,
            post,
            context,
        },
        pkg.templates,
    )
    return {
        html: inlineTemplateStyle(html, pkg.assets),
        siteName: site.name,
        templateId: template.id,
        templateName: template.name,
    }
}

/** 读取 default_template 兜底模板配置值：缺失或为空时回落默认模板名称 */
async function readDefaultTemplateName(deps: SiteDeps, tenantId: number): Promise<string> {
    const row = await deps.rpc.configGet(tenantId, DEFAULT_TEMPLATE_OPTION_KEY)
    if (isRecord(row)) {
        const value = row['value']
        if (typeof value === 'string' && value.trim() !== '') return value.trim()
    }
    return DEFAULT_WEBSITE_TEMPLATE
}

/** 跨名称查找匹配模板：优先 status=active，其次任意状态 */
function findTemplateByName(
    templates: readonly { name: string; status: string; item: SiteTemplateItem }[],
    name: string,
): SiteTemplateItem | null {
    let inactive: SiteTemplateItem | null = null
    for (const row of templates) {
        if (row.name !== name) continue
        if (row.status === 'active') return row.item
        if (inactive === null) inactive = row.item
    }
    return inactive
}

/** 生成内容预览：按激活模板渲染当前编辑器内容，不落库 */
export async function renderContentPreview(
    deps: SiteDeps,
    tenantId: number,
    input: ContentPreviewFields,
): Promise<ContentPreviewResult> {
    const contentType: 'post' | 'page' = input.postType === 'page' ? 'page' : 'post'
    const slug = input.slug.trim() === '' ? PREVIEW_PUBLIC_ID : input.slug.trim()
    const now = new Date().toISOString()
    const post: PublishedPost = {
        id: 0,
        postId: 0,
        publicId: PREVIEW_PUBLIC_ID,
        slug,
        title: input.title,
        excerpt: input.excerpt,
        content: input.content,
        postType: contentType,
        status: 'draft',
        visibility: 'public',
        path: null,
        objectKey: null,
        mode: 'template',
        publishedAt: null,
        updatedAt: now,
    }
    const bodyHtml = await markdownToHtml(input.content)
    const site = await getSite(deps, tenantId)
    // 预览跟随站点当前激活模板；未激活时按 default_template 配置的同名模板兜底，仍无则回退内置预览
    if (site.activeTemplateId !== null) {
        const template = await getActiveTemplate(deps, tenantId, site)
        return renderWithTemplate(deps, tenantId, site, template, contentType, post, slug)
    }
    const defaultTemplate = await readDefaultTemplateName(deps, tenantId)
    const templateRows = (await deps.rpc.templateList(tenantId)).flatMap((row) =>
        isRecord(row) && typeof row['name'] === 'string' && typeof row['status'] === 'string'
            ? [{ name: row['name'], status: row['status'], item: toTemplate(row) }]
            : [],
    )
    const named = findTemplateByName(templateRows, defaultTemplate)
    if (named !== null) {
        return renderWithTemplate(deps, tenantId, site, named, contentType, post, slug)
    }
    return {
        html: renderBuiltinPreview(post, bodyHtml),
        siteName: '内置预览',
        templateId: 0,
        templateName: '默认模板',
    }
}
