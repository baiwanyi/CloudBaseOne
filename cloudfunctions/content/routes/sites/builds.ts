/**
 * 生成与发布路由：生成历史、页面清单、签名预览、差异发布与历史回滚。
 * 复用约定：生成核心见 site-service，发布与补偿见 publish-service；响应统一 V4 包络。
 * 关键约束：同站点同时只允许一个进行中生成/发布；发布失败自动补偿，禁止静默宣称成功。
 */
import { SiteEndpoint } from '@packages/contracts'
import { parseBody, buildListSchema, buildPagesSchema, buildPreviewSchema, buildPublishSchema, buildRollbackSchema } from './fields'
import { handleRoute, readGuards, SITE_PATHS, writeGuards, type ContentRoute } from './shared'
import type { SessionAuthStore } from '../../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, okResult, type ContentPayload } from '../../lib/response'
import { rollbackBuild, publishBuild } from '../../lib/sites/publish-service'
import { createPreview, generateSnapshot, getSite, type SiteDeps } from '../../lib/sites/site-service'
import { requireTenant } from '../../middleware'

export function createBuildRoutes(deps: SiteDeps, store: SessionAuthStore): readonly ContentRoute[] {
    const { rpc } = deps
    return [
        {
            method: 'POST',
            path: SITE_PATHS.buildsList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.BUILDS_LIST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { siteId, limit } = parseBody(buildListSchema, ctx.request)
                    await getSite(deps, tenantId, siteId)
                    const items = await rpc.buildList(tenantId, siteId, limit)
                    return okResult(ctx.scope, { items })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.buildsPages,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.BUILDS_PAGES, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { buildId } = parseBody(buildPagesSchema, ctx.request)
                    const build = await rpc.buildGet(tenantId, buildId)
                    if (build === null) throw new ContentRequestError(404, 'NOT_FOUND', '生成记录不存在')
                    const items = await rpc.buildPagesList(tenantId, buildId)
                    return okResult(ctx.scope, { items })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.buildsPreview,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.BUILDS_PREVIEW, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { siteId } = parseBody(buildPreviewSchema, ctx.request)
                    const site = await getSite(deps, tenantId, siteId)
                    const snapshot = await generateSnapshot(deps, tenantId, site, ctx.scope.uid ?? 'system')
                    const preview = await createPreview(deps, tenantId, site, snapshot.buildId)
                    return okResult(ctx.scope, {
                        buildId: snapshot.buildId,
                        diffSummary: snapshot.diffSummary,
                        preview,
                    })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.buildsPublish,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.BUILDS_PUBLISH, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { siteId, buildId } = parseBody(buildPublishSchema, ctx.request)
                    const site = await getSite(deps, tenantId, siteId)
                    const targetBuildId = buildId ?? (await generateSnapshot(deps, tenantId, site, ctx.scope.uid ?? 'system')).buildId
                    const build = await publishBuild(deps, tenantId, site, targetBuildId)
                    return okResult(ctx.scope, { build })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.buildsRollback,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.BUILDS_ROLLBACK, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { siteId, buildId } = parseBody(buildRollbackSchema, ctx.request)
                    const site = await getSite(deps, tenantId, siteId)
                    const build = await rollbackBuild(deps, tenantId, site, buildId, ctx.scope.uid ?? 'system')
                    return okResult(ctx.scope, { build })
                }),
        },
    ]
}
