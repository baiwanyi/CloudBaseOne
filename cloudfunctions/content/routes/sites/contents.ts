/**
 * 内容关联路由：关联/取消关联、单条增量渲染、下架同步与服务间下架回调。
 * 复用约定：内容权威源为 cbos.posts，本域通过 SiteRpc 读取候选与关联状态；对象清理复用 publish-service。
 * 关键约束：文章 slug 必须符合 URL 安全格式，非法直接拒绝；下架与取消关联立即清理站点对象并同步快照。
 */
import { SiteEndpoint, PermissionCode } from '@packages/contracts'
import {
    parseBody,
    contentLinkSchema,
    contentListSchema,
    contentPreviewSchema,
    contentRenderSchema,
    contentUnlinkSchema,
    internalUnpublishSchema,
} from './fields'
import { handleRoute, internalGuards, readGuards, SITE_PATHS, writeGuards, type ContentRoute } from './shared'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, okResult, type ContentPayload } from '../../lib/response'
import { resolvePostPath } from '../../lib/sites/generator'
import { renderContentPreview } from '../../lib/sites/preview-service'
import { renderSingleContent, restoreTemplatePage, unpublishContent } from '../../lib/sites/publish-service'
import { getSite, toContent, type SiteDeps } from '../../lib/sites/site-service'
import { requireTenant } from '../../middleware'
import { adminGuards } from '../shared'

export function createContentRoutes(deps: SiteDeps): readonly ContentRoute[] {
    const { rpc } = deps
    return [
        {
            method: 'POST',
            path: SITE_PATHS.contentsList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.CONTENTS_LIST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { siteId } = parseBody(contentListSchema, ctx.request)
                    await getSite(deps, tenantId, siteId)
                    const items = await rpc.contentList(tenantId, siteId)
                    const candidates = await rpc.contentCandidates(tenantId, siteId)
                    return okResult(ctx.scope, { items, candidates })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.contentsLink,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.CONTENTS_LINK, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(contentLinkSchema, ctx.request)
                    const site = await getSite(deps, tenantId, input.siteId)
                    const candidates = (await rpc.contentCandidates(tenantId, site.id)) as Array<
                        Record<string, unknown>
                    >
                    const target = candidates.find(
                        (item) =>
                            (input.postId !== undefined && item['postId'] === input.postId) ||
                            (input.publicId !== undefined && item['publicId'] === input.publicId),
                    )
                    if (target === undefined) throw new ContentRequestError(404, 'NOT_FOUND', '内容不存在')
                    const contentType = target['contentType'] === 'page' ? 'page' : 'post'
                    const slug = typeof target['slug'] === 'string' ? target['slug'] : ''
                    const publicId = typeof target['publicId'] === 'string' ? target['publicId'] : ''
                    const postId = typeof target['postId'] === 'number' ? target['postId'] : 0
                    const resolved =
                        contentType === 'page'
                            ? { path: `/p/${publicId}`, objectKey: `p/${publicId}` }
                            : resolvePostPath(slug, publicId, site.settings)
                    const data = await rpc.contentUpsert(
                        tenantId,
                        {
                            action: 'link',
                            siteId: site.id,
                            postId,
                            publicId,
                            path: input.path ?? resolved.path,
                            objectKey: input.objectKey ?? resolved.objectKey,
                        },
                        ctx.scope.uid ?? 'system',
                    )
                    return okResult(ctx.scope, data)
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.contentsUnlink,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.CONTENTS_UNLINK, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(contentUnlinkSchema, ctx.request)
                    const site = await getSite(deps, tenantId, input.siteId)
                    await unpublishContent(deps, tenantId, site, input.publicId)
                    const data = await rpc.contentDelete(tenantId, site.id, input.publicId)
                    return okResult(ctx.scope, { id: data.id })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.contentsRender,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.CONTENTS_RENDER, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(contentRenderSchema, ctx.request)
                    const site = await getSite(deps, tenantId, input.siteId)
                    const value = await rpc.contentGet(tenantId, site.id, input.publicId)
                    if (value === null) throw new ContentRequestError(404, 'NOT_FOUND', '内容未关联到站点')
                    const existing = toContent(value)
                    if (existing.mode === 'upload') {
                        await restoreTemplatePage(deps, tenantId, site, existing)
                    }
                    const refreshed = await rpc.contentGet(tenantId, site.id, input.publicId)
                    if (refreshed === null) throw new ContentRequestError(404, 'NOT_FOUND', '内容未关联到站点')
                    const result = await renderSingleContent(
                        deps,
                        tenantId,
                        site,
                        toContent(refreshed),
                        ctx.scope.uid ?? 'system',
                    )
                    return okResult(ctx.scope, result)
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.contentsPreview,
            guards: adminGuards(PermissionCode.CONTENT_READ),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.CONTENTS_PREVIEW, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(contentPreviewSchema, ctx.request)
                    const preview = await renderContentPreview(deps, tenantId, input)
                    return okResult(ctx.scope, preview, SiteEndpoint.CONTENTS_PREVIEW)
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.contentsSyncUnpublished,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.CONTENTS_SYNC_UNPUBLISHED, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { siteId } = parseBody(contentListSchema, ctx.request)
                    const site = await getSite(deps, tenantId, siteId)
                    const candidates = new Map(
                        ((await rpc.contentCandidates(tenantId, site.id)) as Array<Record<string, unknown>>).map(
                            (item) => [String(item['publicId']), item],
                        ),
                    )
                    const contents = (await rpc.contentList(tenantId, site.id)).map(toContent)
                    let synced = 0
                    for (const content of contents) {
                        const candidate = candidates.get(content.publicId)
                        if (
                            candidate === undefined ||
                            candidate['status'] !== 'published' ||
                            candidate['visibility'] !== 'public'
                        ) {
                            await unpublishContent(deps, tenantId, site, content.publicId)
                            synced += 1
                        }
                    }
                    return okResult(ctx.scope, { synced })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.internalUnpublish,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.INTERNAL_UNPUBLISH, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { publicId, postId, siteId } = parseBody(internalUnpublishSchema, ctx.request)
                    const sites = (await rpc.siteList(tenantId)) as Array<{ id: number }>
                    const targets = siteId === undefined ? sites : sites.filter((item) => item.id === siteId)
                    let removed = 0
                    for (const target of targets) {
                        const site = await getSite(deps, tenantId, target.id)
                        let targetPublicId = publicId
                        if (targetPublicId === undefined && postId !== undefined) {
                            const candidates = (await rpc.contentCandidates(tenantId, site.id)) as Array<
                                Record<string, unknown>
                            >
                            const matched = candidates.find((item) => item['postId'] === postId)
                            targetPublicId = typeof matched?.['publicId'] === 'string' ? matched['publicId'] : undefined
                        }
                        if (targetPublicId === undefined) continue
                        const result = await unpublishContent(deps, tenantId, site, targetPublicId)
                        removed += result.removed.length
                    }
                    return okResult(ctx.scope, { removed })
                }),
        },
    ]
}
