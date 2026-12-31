/**
 * 静态站点生成服务：站点与模板读取、单页渲染、私有桶快照生成与签名预览链接替换。
 * 复用约定：数据经 SiteRpc 读取，对象经 SiteStorage 写入；页面清单与差异计算复用 generator 纯函数。
 * 关键约束：快照包含独立上传页面副本；预览集合独立于线上站点桶，签名链接替换后不指向线上域名。
 */
import { createHash } from 'node:crypto'
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import type {
    SiteBuildPageItem, SiteContentItem, SiteDiffSummary,
    SiteItem, SitePreviewResult, SiteSettings, SiteTemplateItem,
} from '@packages/contracts'
import { loadBuiltinTemplate } from './builtin-templates'
import { SITE_LIMITS } from './config'
import { buildDiffSummary, buildPagePlan, renderRobots, renderSitemap, replacePreviewLinks, type PageSpec, type PublishedPost } from './generator'
import { renderTemplate } from './html-renderer'
import { markdownToHtml } from './markdown'
import { validateTemplatePackage } from './package-guard'
import type { ContentFunctionConfig } from '../config'
import type { SiteRpc } from './rpc'
import type { SiteStorage } from './storage'
import { ContentRequestError } from '../response'

export interface SiteDeps {
    readonly rpc: SiteRpc
    readonly storage: SiteStorage
    readonly config: ContentFunctionConfig
}

export interface BuildRecord {
    readonly id: number
    readonly status: string
    readonly source: string
    readonly sourceBuildId: number | null
    readonly templateId: number | null
    readonly snapshotPrefix: string
    readonly previewPrefix: string | null
    readonly pageCount: number
    readonly totalBytes: number
    readonly diffSummary: SiteDiffSummary | null
    readonly errorCode: string | null
    readonly errorMessage: string | null
    readonly createdAt: string
    readonly publishedAt: string | null
}

function readString(row: Record<string, unknown>, key: string): string {
    const value = row[key]
    return typeof value === 'string' ? value : ''
}

function readNullableString(row: Record<string, unknown>, key: string): string | null {
    const value = row[key]
    return typeof value === 'string' ? value : null
}

/** 数字归一：GATEWAY RDB 可能把 BIGINT 数字序列化为字符串，number 与数字字符串均按数值解析 */
function toFiniteNumber(value: unknown): number | null {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value)
        return Number.isFinite(parsed) ? parsed : null
    }
    return null
}

function readNumber(row: Record<string, unknown>, key: string): number {
    return toFiniteNumber(row[key]) ?? 0
}

function readNullableNumber(row: Record<string, unknown>, key: string): number | null {
    return toFiniteNumber(row[key])
}

function readArray(row: Record<string, unknown>, key: string): string[] {
    const value = row[key]
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function readSettings(row: Record<string, unknown>, key: string): SiteSettings {
    const value = row[key]
    return isRecord(value) ? value as SiteSettings : {}
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
    if (!isRecord(value)) throw new ContentRequestError(404, 'NOT_FOUND', `${label}不存在`)
    return value
}

export function toSite(value: unknown): SiteItem {
    const row = requireRecord(value, '站点')
    return {
        id: readNumber(row, 'id'), slug: readString(row, 'slug'), name: readString(row, 'name'),
        description: readNullableString(row, 'description'), status: readString(row, 'status'),
        bucket: readString(row, 'bucket'), privateBucket: readString(row, 'privateBucket'),
        domain: readNullableString(row, 'domain'), domainStatus: readString(row, 'domainStatus'),
        cdnDomain: readNullableString(row, 'cdnDomain'), settings: readSettings(row, 'settings'),
        activeTemplateId: readNullableNumber(row, 'activeTemplateId'),
        currentBuildId: readNullableNumber(row, 'currentBuildId'),
        createdAt: readString(row, 'createdAt'), updatedAt: readString(row, 'updatedAt'),
    }
}

function toManifest(value: unknown): SiteTemplateItem['manifest'] {
    const row = requireRecord(value, '模板清单')
    const pagesValue = row['pages']
    const pages: Record<string, string> = {}
    if (isRecord(pagesValue)) {
        for (const [key, entry] of Object.entries(pagesValue)) {
            if (typeof entry === 'string') pages[key] = entry
        }
    }
    return {
        schemaVersion: readNumber(row, 'schemaVersion'),
        name: readString(row, 'name'),
        version: readString(row, 'version'),
        pages,
        requiredVars: readArray(row, 'requiredVars'),
        assets: typeof row['assets'] === 'string' ? row['assets'] : undefined,
    }
}

function toDiffSummary(value: unknown): SiteDiffSummary | null {
    if (!isRecord(value)) return null
    return {
        added: readArray(value, 'added'),
        modified: readArray(value, 'modified'),
        removed: readArray(value, 'removed'),
    }
}

export function toTemplate(value: unknown): SiteTemplateItem {
    const row = requireRecord(value, '模板')
    return {
        id: readNumber(row, 'id'), name: readString(row, 'name'),
        version: readString(row, 'version'), packageKey: readString(row, 'packageKey'),
        checksum: readString(row, 'checksum'),
        manifest: toManifest(row['manifest']),
        publishedPrefix: readNullableString(row, 'publishedPrefix'),
        publishedFiles: readArray(row, 'publishedFiles'), status: readString(row, 'status'),
        createdAt: readString(row, 'createdAt'), activatedAt: readNullableString(row, 'activatedAt'),
    }
}

export function toBuild(value: unknown): BuildRecord {
    const row = requireRecord(value, '生成记录')
    const diff = toDiffSummary(row['diffSummary'])
    return {
        id: readNumber(row, 'id'), status: readString(row, 'status'),
        source: readString(row, 'source'), sourceBuildId: readNullableNumber(row, 'sourceBuildId'),
        templateId: readNullableNumber(row, 'templateId'),
        snapshotPrefix: readString(row, 'snapshotPrefix'),
        previewPrefix: readNullableString(row, 'previewPrefix'),
        pageCount: readNumber(row, 'pageCount'), totalBytes: readNumber(row, 'totalBytes'),
        diffSummary: diff, errorCode: readNullableString(row, 'errorCode'),
        errorMessage: readNullableString(row, 'errorMessage'),
        createdAt: readString(row, 'createdAt'), publishedAt: readNullableString(row, 'publishedAt'),
    }
}

export function toBuildPage(value: unknown): SiteBuildPageItem {
    const row = requireRecord(value, '页面清单')
    return {
        id: readNumber(row, 'id'), path: readString(row, 'path'), objectKey: readString(row, 'objectKey'),
        sizeBytes: readNumber(row, 'sizeBytes'), checksum: readString(row, 'checksum'),
        source: row['source'] === 'uploaded' ? 'uploaded' : 'generated',
        contentId: readNullableNumber(row, 'contentId'),
    }
}

export function toContent(value: unknown): SiteContentItem {
    const row = requireRecord(value, '内容关联')
    return {
        id: readNumber(row, 'id'), postId: readNumber(row, 'postId'),
        publicId: readString(row, 'publicId'),
        contentType: row['contentType'] === 'page' ? 'page' : 'post',
        title: readString(row, 'title'), slug: readString(row, 'slug'),
        mode: row['mode'] === 'upload' ? 'upload' : 'template',
        status: readString(row, 'status'), path: readNullableString(row, 'path'),
        objectKey: readNullableString(row, 'objectKey'), renderedFiles: readArray(row, 'renderedFiles'),
        errorCode: readNullableString(row, 'errorCode'), errorMessage: readNullableString(row, 'errorMessage'),
        renderedAt: readNullableString(row, 'renderedAt'), updatedAt: readString(row, 'updatedAt'),
    }
}

export function toPublishedPost(value: unknown): PublishedPost {
    const row = requireRecord(value, '内容')
    return {
        id: readNumber(row, 'id'), postId: readNumber(row, 'postId'),
        publicId: readString(row, 'publicId'), slug: readString(row, 'slug'),
        title: readString(row, 'title'), excerpt: readString(row, 'excerpt'),
        content: readString(row, 'content'),
        postType: row['postType'] === 'page' ? 'page' : 'post',
        status: readString(row, 'status'), visibility: readString(row, 'visibility'),
        path: readNullableString(row, 'path'), objectKey: readNullableString(row, 'objectKey'),
        mode: row['mode'] === 'upload' ? 'upload' : 'template',
        publishedAt: readNullableString(row, 'publishedAt'), updatedAt: readString(row, 'updatedAt'),
    }
}

/** 读取租户唯一站点，缺失时拒绝 */
export async function getSite(deps: SiteDeps, tenantId: number): Promise<SiteItem> {
    const value = await deps.rpc.siteGet(tenantId)
    if (value === null) throw new ContentRequestError(404, 'NOT_FOUND', '站点不存在')
    return toSite(value)
}

/** 读取激活模板，缺失时拒绝生成 */
export async function getActiveTemplate(deps: SiteDeps, tenantId: number, site: SiteItem): Promise<SiteTemplateItem> {
    if (site.activeTemplateId === null) {
        throw new ContentRequestError(400, 'SITE_TEMPLATE_NOT_ACTIVE', '站点尚未激活模板')
    }
    const value = await deps.rpc.templateGet(tenantId, site.activeTemplateId)
    if (value === null || toTemplate(value).status !== 'active') {
        throw new ContentRequestError(400, 'SITE_TEMPLATE_NOT_ACTIVE', '激活模板不可用')
    }
    return toTemplate(value)
}

/** 读取已发布公开且已关联的内容，按类型分组 */
export async function loadPublishedPosts(
    deps: SiteDeps,
    tenantId: number,
): Promise<{ posts: PublishedPost[]; pages: PublishedPost[] }> {
    const limit = Math.max(SITE_LIMITS.indexPostLimit, SITE_LIMITS.archivePostLimit)
    const all = (await deps.rpc.publishedPosts(tenantId, null, limit)).map(toPublishedPost)
    return {
        posts: all.filter((item) => item.postType === 'post'),
        pages: all.filter((item) => item.postType === 'page'),
    }
}

/** 内置模板记录的 packageKey 前缀：指向函数产物内的 templates/{name}/ 目录，不经私有桶 */
const BUILTIN_PACKAGE_PREFIX = 'builtin/'

/** 模板必需站点变量 → 系统配置键回退映射：站点设置缺值时使用 site_* 公开元信息 */
const SITE_VAR_FALLBACKS: Readonly<Record<string, string>> = Object.freeze({
    title: 'site_appname',
    'site.title': 'site_appname',
    description: 'site_description',
    'site.description': 'site_description',
    keywords: 'site_keywords',
    'site.keywords': 'site_keywords',
    author: 'site_author',
    'site.author': 'site_author',
})

/** 站点设置字段 → 系统配置键：渲染数据统一回退的取值来源 */
const SETTINGS_OPTION_FALLBACKS: Readonly<Record<string, string>> = Object.freeze({
    title: 'site_appname',
    description: 'site_description',
    keywords: 'site_keywords',
    author: 'site_author',
})

/** 读取模板必需变量的系统配置回退值：无映射或配置为空返回空串 */
export async function readSystemFallback(deps: SiteDeps, tenantId: number, variable: string): Promise<string> {
    const key = SITE_VAR_FALLBACKS[variable]
    if (key === undefined) return ''
    const row = await deps.rpc.configGet(tenantId, key)
    if (isRecord(row)) {
        const value = row['value']
        if (typeof value === 'string' && value.trim() !== '') return value.trim()
    }
    return ''
}

/** 用系统配置回填站点设置的空元信息（标题、描述、关键词、作者），渲染与激活预检共用同一回退口径 */
export async function applySystemSettingFallbacks(deps: SiteDeps, tenantId: number, settings: SiteSettings): Promise<SiteSettings> {
    const resolved: Record<string, unknown> = { ...settings }
    const missing = Object.entries(SETTINGS_OPTION_FALLBACKS).filter(([field]) => {
        const current = resolved[field]
        return typeof current !== 'string' || current.trim() === ''
    })
    const rows = await Promise.all(missing.map(([, optionKey]) => deps.rpc.configGet(tenantId, optionKey)))
    missing.forEach(([field], index) => {
        const row = rows[index]
        if (isRecord(row) && typeof row['value'] === 'string' && row['value'].trim() !== '') {
            resolved[field] = row['value'].trim()
        }
    })
    return resolved as SiteSettings
}

/** 读取模板文本集合：内置模板直读函数产物目录，上传模板从私有桶下载 zip 解包校验 */
export async function loadTemplatePackage(deps: SiteDeps, template: SiteTemplateItem) {
    if (template.packageKey.startsWith(BUILTIN_PACKAGE_PREFIX)) {
        return loadBuiltinTemplate(template.packageKey.slice(BUILTIN_PACKAGE_PREFIX.length))
    }
    const bytes = await deps.storage.privateDownload(template.packageKey)
    return validateTemplatePackage(bytes, SITE_LIMITS.templateMaxBytes, SITE_LIMITS.templateMaxFiles)
}

export async function loadTemplateTexts(deps: SiteDeps, template: SiteTemplateItem): Promise<Record<string, string>> {
    return (await loadTemplatePackage(deps, template)).templates
}

/** 计算内容校验和 */
export function checksumOf(body: string | Uint8Array): string {
    return createHash('sha256').update(body).digest('hex')
}

/** 渲染单页 HTML（Markdown 正文仅用于内容页） */
export async function renderPageHtml(spec: PageSpec, templates: Readonly<Record<string, string>>): Promise<string> {
    if (spec.source === 'auto') {
        return spec.path === '/sitemap.xml'
            ? renderSitemap(spec.context['paths'] as string[], spec.context['domain'] as string)
            : renderRobots(spec.context['disallow'] as string[], spec.context['domain'] as string)
    }
    if (spec.source === 'uploaded') {
        throw new ContentRequestError(400, 'SITE_PAGE_RENDER_SKIPPED', '独立上传页面不参与模板渲染')
    }
    const template = spec.templateFile === null ? undefined : templates[spec.templateFile]
    if (template === undefined) {
        throw new ContentRequestError(400, 'SITE_TEMPLATE_PAGE_MISSING', `模板缺少页面文件：${spec.templateFile ?? ''}`)
    }
    if (spec.post !== null) {
        const bodyHtml = await markdownToHtml(spec.post.content)
        return renderTemplate(template, { ...spec.context, content: bodyHtml, bodyHtml }, templates)
    }
    return renderTemplate(template, spec.context, templates)
}

export interface SnapshotResult {
    readonly buildId: number
    readonly snapshotPrefix: string
    readonly previewPrefix: string
    readonly diffSummary: SiteDiffSummary
    readonly totalBytes: number
}

/** 生成全站快照：写私有桶、登记页面清单与差异摘要，不触碰站点公有桶 */
export async function generateSnapshot(
    deps: SiteDeps,
    tenantId: number,
    site: SiteItem,
    operator: string,
): Promise<SnapshotResult> {
    const template = await getActiveTemplate(deps, tenantId, site)
    const templates = await loadTemplateTexts(deps, template)
    const { posts, pages } = await loadPublishedPosts(deps, tenantId)
    const contents = (await deps.rpc.contentList(tenantId)).map(toContent)
    const settings = await applySystemSettingFallbacks(deps, tenantId, site.settings)
    const plan = buildPagePlan(
        template.id, settings, posts, pages, template.manifest,
        SITE_LIMITS.maxBuildPages, site.domain, SITE_LIMITS.indexPostLimit, SITE_LIMITS.archivePostLimit,
    )
    const created = await deps.rpc.buildCreate(
        tenantId, template.id, settings as Record<string, unknown>,
        `builds/`, `previews/`, 'generate', null, operator,
    )
    const buildId = created.id
    const snapshotPrefix = created.snapshotPrefix
    const previewPrefix = created.previewPrefix ?? `previews/${buildId}/`
    try {
        const rendered: Array<{ spec: PageSpec; body: Uint8Array; checksum: string; source: 'generated' | 'uploaded' }> = []
        let totalBytes = 0
        for (const spec of plan.pages) {
            let body: Uint8Array
            let source: 'generated' | 'uploaded'
            if (spec.source === 'uploaded') {
                body = await deps.storage.publicDownload(spec.objectKey)
                source = 'uploaded'
                const uploaded = contents.find((item) => item.publicId === spec.post?.publicId)
                for (const asset of uploaded?.renderedFiles ?? []) {
                    if (asset === spec.objectKey) continue
                    const assetBody = await deps.storage.publicDownload(asset)
                    await deps.storage.privateUpload(`${snapshotPrefix}${asset}`, assetBody, '')
                }
            } else {
                const html = await renderPageHtml(spec, templates)
                body = new TextEncoder().encode(html)
                source = 'generated'
            }
            totalBytes += body.length
            if (totalBytes > SITE_LIMITS.maxBuildBytes) {
                throw new ContentRequestError(400, 'SITE_BUILD_LIMIT_EXCEEDED', '生成输出总量超过上限')
            }
            const checksum = checksumOf(body)
            await deps.storage.privateUpload(`${snapshotPrefix}${spec.objectKey}`, body, '')
            rendered.push({ spec, body, checksum, source })
        }
        const pageRows = rendered.map((item) => ({
            path: item.spec.path, objectKey: item.spec.objectKey,
            sizeBytes: item.body.length, checksum: item.checksum,
            source: item.source, contentId: item.spec.contentId,
        }))
        await deps.rpc.buildPagesReplace(tenantId, buildId, pageRows)
        const currentPages = site.currentBuildId === null
            ? []
            : (await deps.rpc.buildPagesList(tenantId, site.currentBuildId)).map(toBuildPage)
        const diffSummary = buildDiffSummary(currentPages, pageRows)
        await deps.rpc.buildUpdate(tenantId, buildId, {
            status: 'previewed', pageCount: pageRows.length, totalBytes, diffSummary,
        })
        return { buildId, snapshotPrefix, previewPrefix, diffSummary, totalBytes }
    } catch (error) {
        const message = error instanceof Error ? error.message : '未知错误'
        await deps.rpc.buildUpdate(tenantId, buildId, {
            status: 'failed', errorCode: error instanceof ContentRequestError ? error.code : 'SITE_BUILD_FAILED',
            errorMessage: message,
        }).catch(() => undefined)
        throw error
    }
}

/** 生成签名预览集合：复制快照与模板资源，替换站内链接为对应签名 URL */
export async function createPreview(
    deps: SiteDeps,
    tenantId: number,
    site: SiteItem,
    buildId: number,
): Promise<SitePreviewResult> {
    const buildValue = await deps.rpc.buildGet(tenantId, buildId)
    if (buildValue === null) throw new ContentRequestError(404, 'NOT_FOUND', '生成记录不存在')
    const build = toBuild(buildValue)
    if (build.status !== 'previewed' && build.status !== 'failed') {
        throw new ContentRequestError(409, 'SITE_BUILD_STATE_INVALID', '当前生成记录不可预览')
    }
    const template = await getActiveTemplate(deps, tenantId, site)
    const pkg = await loadTemplatePackage(deps, template)
    const pages = (await deps.rpc.buildPagesList(tenantId, buildId)).map(toBuildPage)
    const previewPrefix = `previews/${buildId}/`
    const assetKeys: string[] = []
    for (const file of pkg.assets) {
        if (!file.path.startsWith('assets/')) continue
        const key = `theme/${template.id}/${file.path.slice('assets/'.length)}`
        assetKeys.push(key)
        await deps.storage.privateUpload(`${previewPrefix}${key}`, file.data, '')
    }
    const signedKeys: string[] = [...pages.map((page) => page.objectKey), ...assetKeys]
    const signedUrls = await deps.storage.privateSignedUrls(
        signedKeys, SITE_LIMITS.previewExpiresSeconds, previewPrefix,
    )
    const links: SitePreviewResult['links'] = []
    for (const page of pages) {
        const body = await deps.storage.privateDownload(`${build.snapshotPrefix}${page.objectKey}`)
        const isHtml = page.objectKey.endsWith('.html') || !page.objectKey.includes('.')
        const output = isHtml
            ? replacePreviewLinks(new TextDecoder().decode(body), signedUrls)
            : new TextDecoder().decode(body)
        await deps.storage.privateUpload(`${previewPrefix}${page.objectKey}`, output, isHtml ? 'text/html; charset=utf-8' : '')
        const signed = signedUrls[page.objectKey]
        if (signed !== undefined) links.push({ path: page.path, signedUrl: signed })
    }
    const indexUrl = links.find((item) => item.path === '/')?.signedUrl ?? links[0]?.signedUrl ?? ''
    if (indexUrl === '') throw new ContentRequestError(500, 'SITE_PREVIEW_EMPTY', '预览未生成任何页面')
    return {
        buildId, indexUrl, links,
        diffSummary: build.diffSummary ?? { added: [], modified: [], removed: [] },
        expiresInSeconds: SITE_LIMITS.previewExpiresSeconds,
    }
}
