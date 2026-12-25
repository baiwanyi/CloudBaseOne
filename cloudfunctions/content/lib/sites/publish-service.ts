/**
 * 静态站点发布服务：差异发布与失败补偿、历史快照回滚、单条增量渲染、下架清理与页面独立上传同步。
 * 复用约定：仅通过 SiteRpc 与 SiteStorage 访问数据，页面清单与校验和复用 site-service / generator。
 * 关键约束：发布失败必须从上一版本快照补偿恢复，补偿失败标记 needs_manual_recovery；增量与下架同步当前快照。
 */
import type {
    SiteBuildItem, SiteBuildPageItem, SiteContentItem, SiteItem,
} from '@packages/contracts'
import { buildContentContext } from './generator'
import {
    checksumOf, getActiveTemplate, loadPublishedPosts, loadTemplateTexts,
    renderPageHtml, toBuild, toBuildPage, toContent,
    type SiteDeps,
} from './site-service'
import { ContentRequestError } from '../response'

const RESERVED_PREFIXES = ['theme/', 'builds/', 'previews/', 'templates/', 'pages-releases/']

function publishRank(objectKey: string): number {
    if (objectKey.startsWith('p/') || objectKey.startsWith('posts/') || objectKey.startsWith('article/')) return 0
    if (objectKey === 'index.html' || objectKey === 'archive') return 1
    if (objectKey === '404.html') return 2
    if (objectKey === 'sitemap.xml' || objectKey === 'robots.txt') return 3
    return 0
}

function isReserved(objectKey: string): boolean {
    return RESERVED_PREFIXES.some((prefix) => objectKey.startsWith(prefix))
}

function sortForPublish(objectKeys: readonly string[]): string[] {
    return [...objectKeys].sort((a, b) => publishRank(a) - publishRank(b) || a.localeCompare(b))
}

/** 读取当前线上页面清单与构建记录 */
async function loadCurrentBuild(deps: SiteDeps, tenantId: string, site: SiteItem): Promise<{ build: ReturnType<typeof toBuild> | null; pages: SiteBuildPageItem[] }> {
    if (site.currentBuildId === null) return { build: null, pages: [] }
    const value = await deps.rpc.buildGet(tenantId, site.currentBuildId)
    if (value === null) return { build: null, pages: [] }
    const pages = (await deps.rpc.buildPagesList(tenantId, site.currentBuildId)).map(toBuildPage)
    return { build: toBuild(value), pages }
}

/** 断言站点当前无进行中的生成或发布 */
export async function assertNoBuildInProgress(deps: SiteDeps, tenantId: string, siteId: number): Promise<void> {
    const builds = (await deps.rpc.buildList(tenantId, siteId, 1)).map(toBuild)
    if (builds.some((item) => ['generating', 'previewed', 'publishing'].includes(item.status))) {
        throw new ContentRequestError(409, 'SITE_BUILD_IN_PROGRESS', '站点已有进行中的生成或发布')
    }
}

/** 清理预览快照对象 */
export async function cleanupPreview(deps: SiteDeps, siteId: number, buildId: number): Promise<void> {
    const prefix = `previews/${siteId}/${buildId}/`
    const paths = (await deps.storage.privateList(siteId, prefix))
        .map((path) => (path.startsWith(`${siteId}/`) ? path.slice(`${siteId}/`.length) : path))
        .filter((path) => path.startsWith(prefix))
    if (paths.length > 0) await deps.storage.privateRemove(siteId, paths)
}

/** 发布指定快照到站点桶，失败时从上一 published 快照补偿恢复 */
export async function publishBuild(
    deps: SiteDeps,
    tenantId: string,
    site: SiteItem,
    buildId: number,
): Promise<SiteBuildItem> {
    const buildValue = await deps.rpc.buildGet(tenantId, buildId)
    if (buildValue === null) throw new ContentRequestError(404, 'NOT_FOUND', '生成记录不存在')
    const build = toBuild(buildValue)
    if (build.status !== 'previewed' && build.status !== 'failed') {
        throw new ContentRequestError(409, 'SITE_BUILD_STATE_INVALID', '当前生成记录不可发布')
    }
    const nextPages = (await deps.rpc.buildPagesList(tenantId, buildId)).map(toBuildPage)
    if (nextPages.length === 0) throw new ContentRequestError(409, 'SITE_BUILD_EMPTY', '生成快照为空')
    const current = await loadCurrentBuild(deps, tenantId, site)
    const currentMap = new Map(current.pages.map((page) => [page.path, page]))
    const nextMap = new Map(nextPages.map((page) => [page.path, page]))
    const uploadKeys = sortForPublish(
        nextPages
            .filter((page) => {
                const prev = currentMap.get(page.path)
                return prev === undefined || prev.checksum !== page.checksum || prev.objectKey !== page.objectKey
            })
            .map((page) => page.objectKey),
    )
    const contents = (await deps.rpc.contentList(tenantId, site.id)).map(toContent)
    const removedKeys: string[] = []
    for (const prev of current.pages) {
        if (nextMap.has(prev.path) || isReserved(prev.objectKey)) continue
        removedKeys.push(prev.objectKey)
        const linked = contents.find((item) => item.path === prev.path)
        if (linked !== undefined) removedKeys.push(...linked.renderedFiles)
    }
    await deps.rpc.buildUpdate(tenantId, buildId, { status: 'publishing' })
    const written: string[] = []
    const deleted: string[] = []
    try {
        for (const key of uploadKeys) {
            const body = await deps.storage.privateDownload(site.id, `${build.snapshotPrefix}${key}`)
            await deps.storage.publicUpload(site.id, key, body, '')
            written.push(key)
        }
        for (const key of removedKeys) {
            await deps.storage.publicRemove(site.id, [key])
            deleted.push(key)
        }
        await deps.rpc.buildUpdate(tenantId, buildId, { status: 'published', publish: true })
        await cleanupPreview(deps, site.id, buildId).catch(() => undefined)
        const updated = await deps.rpc.buildGet(tenantId, buildId)
        return toSiteBuild(updated)
    } catch (error) {
        const reason = error instanceof Error ? error.message : '未知错误'
        try {
            if (current.build !== null) {
                for (const key of [...written, ...deleted]) {
                    const snapshotPage = current.pages.find((page) => page.objectKey === key)
                    if (snapshotPage !== undefined) {
                        const body = await deps.storage.privateDownload(site.id, `${current.build.snapshotPrefix}${key}`)
                        await deps.storage.publicUpload(site.id, key, body, '')
                    } else {
                        await deps.storage.publicRemove(site.id, [key])
                    }
                }
            } else {
                await deps.storage.publicRemove(site.id, written)
            }
            await deps.rpc.buildUpdate(tenantId, buildId, {
                status: 'failed', errorCode: error instanceof ContentRequestError ? error.code : 'SITE_PUBLISH_FAILED',
                errorMessage: reason,
            })
        } catch {
            await deps.rpc.buildUpdate(tenantId, buildId, {
                status: 'needs_manual_recovery', errorCode: 'SITE_PUBLISH_COMPENSATION_FAILED',
                errorMessage: '发布失败且自动补偿未完成，请执行回滚',
            }).catch(() => undefined)
            throw new ContentRequestError(500, 'SITE_PUBLISH_COMPENSATION_FAILED', '发布失败且自动补偿未完成，请执行回滚')
        }
        throw error
    }
}

function toSiteBuild(value: unknown): SiteBuildItem {
    const build = toBuild(value)
    return {
        id: build.id, siteId: build.siteId, status: build.status, source: build.source,
        sourceBuildId: build.sourceBuildId, templateId: build.templateId,
        snapshotPrefix: build.snapshotPrefix, previewPrefix: build.previewPrefix,
        pageCount: build.pageCount, totalBytes: build.totalBytes, diffSummary: build.diffSummary,
        errorCode: build.errorCode, errorMessage: build.errorMessage,
        createdAt: build.createdAt, publishedAt: build.publishedAt,
    }
}

/** 从历史快照回滚：重建页面集合并记录一条 source=rollback 的发布版本 */
export async function rollbackBuild(
    deps: SiteDeps,
    tenantId: string,
    site: SiteItem,
    historyBuildId: number,
    operator: string,
): Promise<SiteBuildItem> {
    await assertNoBuildInProgress(deps, tenantId, site.id)
    const historyValue = await deps.rpc.buildGet(tenantId, historyBuildId)
    if (historyValue === null) throw new ContentRequestError(404, 'NOT_FOUND', '历史生成记录不存在')
    const history = toBuild(historyValue)
    if (history.siteId !== site.id || !['published', 'superseded'].includes(history.status)) {
        throw new ContentRequestError(400, 'SITE_ROLLBACK_INVALID', '历史版本不可回滚')
    }
    const historyPages = (await deps.rpc.buildPagesList(tenantId, historyBuildId)).map(toBuildPage)
    const current = await loadCurrentBuild(deps, tenantId, site)
    const historyMap = new Map(historyPages.map((page) => [page.path, page]))
    const created = await deps.rpc.buildCreate(
        tenantId, site.id, history.templateId, site.settings as Record<string, unknown>,
        history.snapshotPrefix, null, 'rollback', historyBuildId, operator,
    )
    const buildId = created.id
    const snapshotPrefix = created.snapshotPrefix
    const rows = historyPages.map((page) => ({
        path: page.path, objectKey: page.objectKey, sizeBytes: page.sizeBytes,
        checksum: page.checksum, source: page.source, contentId: page.contentId,
    }))
    try {
        for (const page of historyPages) {
            const body = await deps.storage.privateDownload(site.id, `${history.snapshotPrefix}${page.objectKey}`)
            await deps.storage.privateUpload(site.id, `${snapshotPrefix}${page.objectKey}`, body, '')
            await deps.storage.publicUpload(site.id, page.objectKey, body, '')
        }
        for (const page of current.pages) {
            if (historyMap.has(page.path) || isReserved(page.objectKey)) continue
            await deps.storage.publicRemove(site.id, [page.objectKey])
        }
        await deps.rpc.buildPagesReplace(tenantId, buildId, rows)
        await deps.rpc.buildUpdate(tenantId, buildId, {
            status: 'published', publish: true, pageCount: rows.length,
            totalBytes: rows.reduce((sum, item) => sum + item.sizeBytes, 0),
        })
        return toSiteBuild(await deps.rpc.buildGet(tenantId, buildId))
    } catch (error) {
        const message = error instanceof Error ? error.message : '未知错误'
        await deps.rpc.buildUpdate(tenantId, buildId, {
            status: 'failed', errorCode: 'SITE_ROLLBACK_FAILED', errorMessage: message,
        }).catch(() => undefined)
        throw error
    }
}

/** 单条增量渲染：写站点桶并同步当前快照与页面清单 */
export async function renderSingleContent(
    deps: SiteDeps,
    tenantId: string,
    site: SiteItem,
    content: SiteContentItem,
    operator: string,
): Promise<{ requiresIndexRefresh: boolean }> {
    await assertNoBuildInProgress(deps, tenantId, site.id)
    const current = await loadCurrentBuild(deps, tenantId, site)
    if (current.build === null) throw new ContentRequestError(409, 'SITE_BUILD_MISSING', '请先执行全站生成')
    if (content.mode === 'upload') throw new ContentRequestError(400, 'SITE_PAGE_UPLOAD_LOCKED', '独立上传页面不支持模板增量渲染')
    const template = await getActiveTemplate(deps, tenantId, site)
    const templates = await loadTemplateTexts(deps, site.id, template)
    const { posts, pages } = await loadPublishedPosts(deps, tenantId, site.id)
    const collection = content.contentType === 'page' ? pages : posts
    const post = collection.find((item) => item.publicId === content.publicId)
    if (post === undefined) throw new ContentRequestError(404, 'NOT_FOUND', '内容未发布或不可公开访问')
    const path = content.path ?? (content.contentType === 'page' ? `/p/${content.publicId}` : '')
    const objectKey = content.objectKey ?? (content.contentType === 'page' ? `p/${content.publicId}` : '')
    if (path === '' || objectKey === '') throw new ContentRequestError(400, 'SITE_CONTENT_PATH_MISSING', '内容缺少页面路径')
    const html = await renderPageHtml({
        path, objectKey, templateFile: template.manifest.pages[content.contentType] ?? null,
        source: 'generated', contentId: content.id, post,
        context: {
            ...buildContentContext({}, post, path, site.settings, site.domain === null ? '' : `https://${site.domain}`),
            site: { ...site.settings, assetBase: `/theme/${template.id}/`, domain: site.domain ?? '' },
            assetBase: `/theme/${template.id}/`,
            content: '', bodyHtml: '',
        },
    }, templates)
    const body = new TextEncoder().encode(html)
    const checksum = checksumOf(body)
    const oldPath = content.path
    await deps.storage.publicUpload(site.id, objectKey, body, 'text/html; charset=utf-8')
    await deps.storage.privateUpload(site.id, `${current.build.snapshotPrefix}${objectKey}`, body, 'text/html; charset=utf-8')
    const rows = current.pages
        .filter((page) => page.path !== path && page.path !== oldPath)
        .concat([{ id: 0, path, objectKey, sizeBytes: body.length, checksum, source: 'generated' as const, contentId: content.id }])
    await deps.rpc.buildPagesReplace(tenantId, current.build.id, rows)
    if (oldPath !== null && oldPath !== path && content.objectKey !== null && content.objectKey !== objectKey) {
        await deps.storage.publicRemove(site.id, [content.objectKey])
        await deps.storage.privateRemove(site.id, [`${current.build.snapshotPrefix}${content.objectKey}`])
    }
    const renderedHash = checksumOf(`${post.content}|${template.id}|${JSON.stringify(site.settings)}`)
    await deps.rpc.contentUpsert(tenantId, {
        action: 'update', siteId: site.id, publicId: content.publicId,
        status: 'published', path, objectKey, rendered: true, renderedHash,
        renderedFiles: [objectKey],
    }, operator)
    return { requiresIndexRefresh: content.contentType === 'post' }
}

/** 内容下架：删除站点对象并同步当前快照与关联状态 */
export async function unpublishContent(
    deps: SiteDeps,
    tenantId: string,
    site: SiteItem,
    publicId: string,
): Promise<{ removed: string[] }> {
    const contentValue = await deps.rpc.contentGet(tenantId, site.id, publicId)
    if (contentValue === null) return { removed: [] }
    const content = toContent(contentValue)
    const removed: string[] = []
    const keys = [content.objectKey, ...content.renderedFiles].filter((key): key is string => key !== null && key.length > 0)
    for (const key of keys) {
        await deps.storage.publicRemove(site.id, [key])
        removed.push(key)
    }
    await deps.rpc.contentUpsert(tenantId, {
        action: 'update', siteId: site.id, publicId,
        status: 'unpublished', path: null, objectKey: null, renderedFiles: [],
    }, 'system')
    const current = await loadCurrentBuild(deps, tenantId, site)
    if (current.build !== null) {
        const rows = current.pages.filter((page) => page.path !== content.path)
        await deps.rpc.buildPagesReplace(tenantId, current.build.id, rows)
        for (const key of keys) {
            await deps.storage.privateRemove(site.id, [`${current.build.snapshotPrefix}${key}`])
        }
    }
    return { removed }
}

/** 页面独立上传：先写资源后写主 HTML，并同步当前 build 快照与清单 */
export async function publishUploadedPage(
    deps: SiteDeps,
    tenantId: string,
    site: SiteItem,
    content: SiteContentItem,
    html: string,
    assets: readonly { path: string; data: Uint8Array }[],
    sourcePackageKey: string,
    operator: string,
): Promise<{ path: string; files: string[] }> {
    await assertNoBuildInProgress(deps, tenantId, site.id)
    const current = await loadCurrentBuild(deps, tenantId, site)
    const path = `/p/${content.publicId}`
    const objectKey = `p/${content.publicId}`
    const assetKeys = assets.map((asset) => `p/${content.publicId}/${asset.path}`)
    const files = [objectKey, ...assetKeys]
    for (const asset of assets) {
        const key = `p/${content.publicId}/${asset.path}`
        await deps.storage.publicUpload(site.id, key, asset.data, '')
        if (current.build !== null) {
            await deps.storage.privateUpload(site.id, `${current.build.snapshotPrefix}${key}`, asset.data, '')
        }
    }
    const body = new TextEncoder().encode(html)
    await deps.storage.publicUpload(site.id, objectKey, body, 'text/html; charset=utf-8')
    if (current.build !== null) {
        await deps.storage.privateUpload(site.id, `${current.build.snapshotPrefix}${objectKey}`, body, 'text/html; charset=utf-8')
        const rows = current.pages
            .filter((page) => page.path !== path && page.path !== content.path)
            .concat([{
                id: 0, path, objectKey, sizeBytes: body.length,
                checksum: checksumOf(body), source: 'uploaded' as const, contentId: content.id,
            }])
        await deps.rpc.buildPagesReplace(tenantId, current.build.id, rows)
    }
    await deps.rpc.contentUpsert(tenantId, {
        action: 'update', siteId: site.id, publicId: content.publicId,
        mode: 'upload', status: 'published', path, objectKey,
        rendered: true, renderedFiles: files, sourcePackageKey,
    }, operator)
    return { path, files }
}

/** 恢复页面为模板生成并清理独立上传资源 */
export async function restoreTemplatePage(
    deps: SiteDeps,
    tenantId: string,
    site: SiteItem,
    content: SiteContentItem,
): Promise<void> {
    const keys = content.renderedFiles.filter((key) => key !== content.objectKey)
    if (keys.length > 0) await deps.storage.publicRemove(site.id, keys)
    await deps.rpc.contentUpsert(tenantId, {
        action: 'update', siteId: site.id, publicId: content.publicId,
        mode: 'template', status: 'linked', path: null, objectKey: null, renderedFiles: [],
    }, 'system')
}

/** 站点删除时清理登记桶中的全部对象 */
export async function cleanupSiteBuckets(deps: SiteDeps, site: SiteItem): Promise<void> {
    const publicKeys = await deps.storage.publicList(site.id, '')
    if (publicKeys.length > 0) await deps.storage.publicRemove(site.id, publicKeys)
    const privateKeys = await deps.storage.privateList(site.id, '')
    if (privateKeys.length > 0) await deps.storage.privateRemove(site.id, privateKeys)
}
