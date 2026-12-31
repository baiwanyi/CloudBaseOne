/**
 * 内容关联路由：关联/取消关联、单条增量渲染、下架同步与服务间下架回调。
 * 复用约定：内容权威源为 cbos.posts，本域通过 SiteRpc 读取候选与关联状态；对象清理复用 publish-service。
 * 关键约束：文章 slug 必须符合 URL 安全格式，非法直接拒绝；下架与取消关联立即清理站点对象并同步快照。
 */
import { SiteEndpoint, PermissionCode, type ContentPreviewFields } from '@packages/contracts'
import {
    parseBody,
    contentLinkSchema,
    contentPreviewSchema,
    contentRenderSchema,
    contentUnlinkSchema,
    internalUnpublishSchema,
} from './fields'
import { handleRoute, internalGuards, readGuards, SITE_PATHS, writeGuards, type ContentRoute } from './shared'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, okResult, type ContentPayload } from '../../lib/response'
import { createCloudBaseRpc } from '../../lib/rpc'
import { resolvePostPath } from '../../lib/sites/generator'
import { renderContentPreview } from '../../lib/sites/preview-service'
import { renderSingleContent, restoreTemplatePage, unpublishContent } from '../../lib/sites/publish-service'
import { getSite, toContent, type SiteDeps } from '../../lib/sites/site-service'
import { requireTenant } from '../../middleware'
import { adminGuards } from '../shared'

/** 按 publicId 读取已保存内容并组装预览字段，供列表页单次请求渲染预览 */
async function readPreviewFieldsByPublicId(
    deps: SiteDeps,
    tenantId: number,
    publicId: string,
    postType: string,
): Promise<ContentPreviewFields> {
    const detail = await createCloudBaseRpc(deps.config).adminGet(tenantId, publicId)
    if (detail === null) throw new ContentRequestError(404, 'NOT_FOUND', '内容不存在')
    return {
        postType,
        title: detail.title,
        slug: detail.slug,
        excerpt: detail.excerpt,
        content: detail.content,
    }
}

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
                    await getSite(deps, tenantId)
                    const items = await rpc.contentList(tenantId)
                    const candidates = await rpc.contentCandidates(tenantId)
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
                    const site = await getSite(deps, tenantId)
                    const candidates = (await rpc.contentCandidates(tenantId)) as Array<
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
                    const site = await getSite(deps, tenantId)
                    await unpublishContent(deps, tenantId, site, input.publicId)
                    const data = await rpc.contentDelete(tenantId, input.publicId)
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
                    const site = await getSite(deps, tenantId)
                    const value = await rpc.contentGet(tenantId, input.publicId)
                    if (value === null) throw new ContentRequestError(404, 'NOT_FOUND', '内容未关联到站点')
                    const existing = toContent(value)
                    if (existing.mode === 'upload') {
                        await restoreTemplatePage(deps, tenantId, existing)
                    }
                    const refreshed = await rpc.contentGet(tenantId, input.publicId)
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
                    const fields =
                        'publicId' in input
                            ? await readPreviewFieldsByPublicId(deps, tenantId, input.publicId, input.postType)
                            : input
                    const preview = await renderContentPreview(deps, tenantId, fields)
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
                    const site = await getSite(deps, tenantId)
                    const candidates = new Map(
                        ((await rpc.contentCandidates(tenantId)) as Array<Record<string, unknown>>).map(
                            (item) => [String(item['publicId']), item],
                        ),
                    )
                    const contents = (await rpc.contentList(tenantId)).map(toContent)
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
                    const { publicId, postId } = parseBody(internalUnpublishSchema, ctx.request)
                    const site = await getSite(deps, tenantId)
                    let targetPublicId = publicId
                    if (targetPublicId === undefined && postId !== undefined) {
                        const candidates = (await rpc.contentCandidates(tenantId)) as Array<
                            Record<string, unknown>
                        >
                        const matched = candidates.find((item) => item['postId'] === postId)
                        targetPublicId = typeof matched?.['publicId'] === 'string' ? matched['publicId'] : undefined
                    }
                    let removed = 0
                    if (targetPublicId !== undefined) {
                        const result = await unpublishContent(deps, tenantId, site, targetPublicId)
                        removed = result.removed.length
                    }
                    return okResult(ctx.scope, { removed })
                }),
        },
    ]
}
