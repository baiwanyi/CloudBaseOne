/**
 * 页面清单与预览链接生成：按站点设置、模板与已关联内容规划页面，并计算差异与签名预览替换。
 * 复用约定：数据上下文与白名单变量对齐 html-renderer；差异摘要对齐 static_site_builds.diff_summary。
 * 关键约束：slug 必须符合 URL 安全格式；首页唯一使用 index.html；预览仅替换站内链接，不替换正文与外链。
 */
import type { SiteDiffSummary, SiteSettings, SiteTemplateManifest } from '@packages/contracts'
import { escapeHtml } from './html-renderer'
import { validateObjectPath } from './package-guard'
import { ContentRequestError } from '../response'

const SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,79}$/
const PUBLISH_PATHS = new Set(['/', '/archive', '/404.html', '/sitemap.xml', '/robots.txt'])
const ATTR_PATTERN = /(<(?:a|link|img|script)\b[^>]*?\b(?:href|src)\s*=\s*")([^"]*)(")/gi
const HTML_ENTITY_ESCAPE: Readonly<Record<string, string>> = { '&': '&amp;', '"': '&quot;' }

export interface PublishedPost {
    readonly id: number
    readonly postId: number
    readonly publicId: string
    readonly slug: string
    readonly title: string
    readonly excerpt: string
    readonly content: string
    readonly postType: 'post' | 'page'
    readonly status: string
    readonly visibility: string
    readonly path: string | null
    readonly objectKey: string | null
    readonly mode: 'template' | 'upload'
    readonly publishedAt: string | null
    readonly updatedAt: string
}

export interface PageSpec {
    readonly path: string
    readonly objectKey: string
    readonly templateFile: string | null
    readonly source: 'generated' | 'uploaded' | 'auto'
    readonly contentId: number | null
    readonly post: PublishedPost | null
    readonly context: Record<string, unknown>
}

export interface BuildPlan {
    readonly pages: readonly PageSpec[]
    readonly manifest: SiteTemplateManifest
    readonly assetBase: string
}

/** 校验文章 slug 是否符合静态站点 URL 安全格式 */
export function isValidPostSlug(slug: string): boolean {
    return SLUG_PATTERN.test(slug)
}

/** 计算文章访问路径与对象键，拒绝非法 slug */
export function resolvePostPath(
    slug: string,
    publicId: string,
    settings: SiteSettings,
): { path: string; objectKey: string } {
    if (settings.postPath === '/article/{publicId}') {
        return { path: `/article/${publicId}`, objectKey: `article/${publicId}` }
    }
    if (!isValidPostSlug(slug)) {
        throw new ContentRequestError(400, 'SITE_CONTENT_SLUG_INVALID', `文章 slug 不符合 URL 安全格式：${slug}`)
    }
    return { path: `/posts/${slug}`, objectKey: `posts/${slug}` }
}

function escapeAttr(value: string): string {
    return value.replace(/[&"]/g, (char) => HTML_ENTITY_ESCAPE[char] ?? char)
}

/** 构建全站生成页面清单 */
export function buildPagePlan(
    templateId: number,
    settings: SiteSettings,
    posts: readonly PublishedPost[],
    pages: readonly PublishedPost[],
    manifest: SiteTemplateManifest,
    maxPages: number,
    domain: string | null,
    indexPostLimit: number,
    archivePostLimit: number,
): BuildPlan {
    if (manifest.schemaVersion !== 1) {
        throw new ContentRequestError(400, 'SITE_TEMPLATE_PRECHECK_FAILED', '模板清单版本不受支持')
    }
    const assetBase = `/theme/${templateId}/`
    const baseUrl = domain !== null && domain.length > 0 ? `https://${domain}` : ''
    const siteVars = {
        title: settings.title ?? '',
        description: settings.description ?? '',
        keywords: settings.keywords ?? '',
        author: settings.author ?? '',
        domain: domain ?? '',
        baseUrl,
        assetBase,
        menu: settings.menu ?? [],
        footer: settings.footer ?? '',
        logo: settings.logo ?? '',
    }
    const articlePosts = posts.filter((item) => item.postType === 'post')
    const listItems = articlePosts.map((item) => ({
        title: item.title,
        excerpt: item.excerpt,
        slug: item.slug,
        publicId: item.publicId,
        url: resolvePostPath(item.slug, item.publicId, settings).path,
        publishedAt: item.publishedAt ?? '',
    }))
    const common = {
        site: siteVars,
        assetBase,
        posts: listItems.slice(0, indexPostLimit),
        pages: pages.map((item) => ({
            title: item.title,
            excerpt: item.excerpt,
            slug: item.slug,
            publicId: item.publicId,
            url: `/p/${item.publicId}`,
            publishedAt: item.publishedAt ?? '',
        })),
        hasPosts: listItems.length > 0,
        hasPages: pages.length > 0,
    }
    const specs: PageSpec[] = []
    const seenPaths = new Set<string>()
    const seenKeys = new Set<string>()
    const push = (spec: PageSpec): void => {
        if (seenPaths.has(spec.path.toLowerCase()) || seenKeys.has(spec.objectKey.toLowerCase())) {
            throw new ContentRequestError(409, 'SITE_BUILD_PATH_CONFLICT', `页面路径冲突：${spec.path}`)
        }
        validateObjectPath(spec.objectKey)
        seenPaths.add(spec.path.toLowerCase())
        seenKeys.add(spec.objectKey.toLowerCase())
        specs.push(spec)
    }
    const pushContent = (spec: PageSpec): void => {
        if (PUBLISH_PATHS.has(spec.path)) {
            throw new ContentRequestError(409, 'SITE_BUILD_PATH_CONFLICT', `内容路径占用保留路径：${spec.path}`)
        }
        push(spec)
    }
    if (manifest.pages['index'] !== undefined) {
        push({
            path: '/',
            objectKey: 'index.html',
            templateFile: manifest.pages['index'],
            source: 'generated',
            contentId: null,
            post: null,
            context: { ...common, ...siteVars, title: siteVars.title },
        })
    }
    if (manifest.pages['archive'] !== undefined) {
        push({
            path: '/archive',
            objectKey: 'archive',
            templateFile: manifest.pages['archive'],
            source: 'generated',
            contentId: null,
            post: null,
            context: { ...common, ...siteVars, posts: listItems.slice(0, archivePostLimit), title: '文章列表' },
        })
    }
    if (manifest.pages['post'] !== undefined) {
        for (const post of articlePosts) {
            const resolved = resolvePostPath(post.slug, post.publicId, settings)
            pushContent({
                path: resolved.path,
                objectKey: resolved.objectKey,
                templateFile: manifest.pages['post'],
                source: 'generated',
                contentId: post.id,
                post,
                context: buildContentContext(common as Record<string, unknown>, post, resolved.path, settings, baseUrl),
            })
        }
    }
    if (manifest.pages['page'] !== undefined) {
        for (const page of pages) {
            const path = `/p/${page.publicId}`
            const objectKey = `p/${page.publicId}`
            const isUpload = page.mode === 'upload'
            pushContent({
                path,
                objectKey,
                templateFile: isUpload ? null : (manifest.pages['page'] ?? null),
                source: isUpload ? 'uploaded' : 'generated',
                contentId: page.id,
                post: page,
                context: isUpload
                    ? {}
                    : buildContentContext(common as Record<string, unknown>, page, path, settings, baseUrl),
            })
        }
    }
    if (manifest.pages['notFound'] !== undefined) {
        push({
            path: '/404.html',
            objectKey: '404.html',
            templateFile: manifest.pages['notFound'],
            source: 'generated',
            contentId: null,
            post: null,
            context: { ...common, ...siteVars, title: '页面不存在' },
        })
    }
    const allPaths = [...specs.filter((item) => item.source !== 'uploaded').map((item) => item.path), '/theme/']
    push({
        path: '/sitemap.xml',
        objectKey: 'sitemap.xml',
        templateFile: null,
        source: 'auto',
        contentId: null,
        post: null,
        context: { paths: allPaths, domain: siteVars.domain },
    })
    push({
        path: '/robots.txt',
        objectKey: 'robots.txt',
        templateFile: null,
        source: 'auto',
        contentId: null,
        post: null,
        context: { disallow: settings.robotsDisallow ?? [], domain: siteVars.domain },
    })
    if (specs.length + 2 > maxPages) {
        throw new ContentRequestError(400, 'SITE_BUILD_LIMIT_EXCEEDED', `生成页面数超过上限 ${maxPages}`)
    }
    return { pages: specs, manifest, assetBase }
}

export function buildContentContext(
    common: Record<string, unknown>,
    post: PublishedPost,
    url: string,
    settings: SiteSettings,
    baseUrl: string,
): Record<string, unknown> {
    const excerpt = post.excerpt || (typeof settings.description === 'string' ? settings.description : '')
    const contentUrlBase = post.postType === 'page' ? `/p/${post.publicId}/` : `${url}/`
    return {
        ...common,
        title: post.title,
        excerpt: post.excerpt,
        slug: post.slug,
        publicId: post.publicId,
        url,
        publishedAt: post.publishedAt ?? '',
        updatedAt: post.updatedAt,
        canonicalUrl: `${baseUrl}${url}`,
        seoDescription: excerpt,
        ogImage:
            typeof settings.ogImage === 'string'
                ? settings.ogImage
                : typeof settings.logo === 'string'
                  ? settings.logo
                  : '',
        contentUrlBase,
    }
}

/** 生成 sitemap.xml 内容 */
export function renderSitemap(paths: readonly string[], domain: string): string {
    const base = domain.length > 0 ? `https://${domain}` : ''
    const urls = paths
        .filter((path) => path !== '/theme/')
        .map((path) => `  <url><loc>${escapeHtml(`${base}${path}`)}</loc></url>`)
        .join('\n')
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
}

/** 生成 robots.txt 内容 */
export function renderRobots(disallow: readonly string[], domain: string): string {
    const lines = ['User-agent: *', ...disallow.map((path) => `Disallow: ${path}`)]
    if (domain.length > 0) lines.push(`Sitemap: https://${domain}/sitemap.xml`)
    return `${lines.join('\n')}\n`
}

/** 对比当前线上与本次页面清单，输出新增/修改/删除路径摘要 */
export function buildDiffSummary(
    current: ReadonlyArray<{ path: string; objectKey: string; checksum: string }>,
    next: ReadonlyArray<{ path: string; objectKey: string; checksum: string; source: string }>,
): SiteDiffSummary {
    const currentMap = new Map(current.map((item) => [item.path, item]))
    const nextMap = new Map(next.map((item) => [item.path, item]))
    const added: string[] = []
    const modified: string[] = []
    const removed: string[] = []
    for (const item of next) {
        const prev = currentMap.get(item.path)
        if (prev === undefined) added.push(item.path)
        else if (prev.checksum !== item.checksum || prev.objectKey !== item.objectKey) modified.push(item.path)
    }
    for (const item of current) {
        if (!nextMap.has(item.path)) removed.push(item.path)
    }
    return { added, modified, removed }
}

/** 精确替换 HTML 中指向站内路径的链接为签名 URL，不替换外链与正文文本 */
export function replacePreviewLinks(html: string, signedUrls: Readonly<Record<string, string>>): string {
    return html.replace(ATTR_PATTERN, (full, prefix: string, url: string, suffix: string) => {
        if (!url.startsWith('/') || url.startsWith('//')) return full
        const clean = url.split('#')[0]?.split('?')[0] ?? url
        const signed = signedUrls[clean]
        if (signed === undefined) return full
        const hash = url.includes('#') ? `#${url.split('#')[1] ?? ''}` : ''
        return `${prefix}${escapeAttr(signed)}${hash}${suffix}`
    })
}
