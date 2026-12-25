/**
 * 站点管理路由：列表、详情、创建、更新与软删除。
 * 复用约定：字段经 zod 校验，数据经 SiteRpc 读写，删除时清理该站点前缀下全部对象。
 * 关键约束：存储统一使用 CloudBase 默认云存储桶，站点删除需 slug 二次确认且拒绝进行中生成。
 */
import { MEDIA_STORAGE_BUCKET, SiteEndpoint } from '@packages/contracts'
import type { SiteDetail } from '@packages/contracts'
import { parseBody, siteCreateSchema, siteDeleteSchema, siteGetSchema, siteUpdateSchema } from './fields'
import { handleRoute, readGuards, SITE_PATHS, writeGuards, type ContentRoute } from './shared'
import type { SessionAuthStore } from '../../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, okResult, type ContentPayload } from '../../lib/response'
import { cleanupSiteBuckets } from '../../lib/sites/publish-service'
import { getSite, toBuild, toSite, toTemplate, type SiteDeps } from '../../lib/sites/site-service'
import { requireTenant } from '../../middleware'

export function createSiteRoutes(deps: SiteDeps, store: SessionAuthStore): readonly ContentRoute[] {
    const { rpc } = deps
    return [
        {
            method: 'POST',
            path: SITE_PATHS.list,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.LIST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const items = await rpc.siteList(tenantId)
                    return okResult(ctx.scope, { items })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.get,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.GET, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id, slug } = parseBody(siteGetSchema, ctx.request)
                    const value = await rpc.siteGet(tenantId, id ?? null, slug ?? null)
                    if (value === null) throw new ContentRequestError(404, 'NOT_FOUND', '站点不存在')
                    const site = toSite(value)
                    const activeValue = site.activeTemplateId === null
                        ? null
                        : await rpc.templateGet(tenantId, site.activeTemplateId)
                    const currentValue = site.currentBuildId === null
                        ? null
                        : await rpc.buildGet(tenantId, site.currentBuildId)
                    const detail: SiteDetail = {
                        ...site,
                        pendingUnpublishCount: await rpc.pendingUnpublishCount(tenantId, site.id),
                        activeTemplate: activeValue === null ? null : toTemplate(activeValue),
                        currentBuild: currentValue === null ? null : toBuild(currentValue),
                    }
                    return okResult(ctx.scope, { item: detail })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.create,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.CREATE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(siteCreateSchema, ctx.request)
                    const data = await rpc.siteUpsert(tenantId, {
                        ...input,
                        bucket: MEDIA_STORAGE_BUCKET,
                        privateBucket: MEDIA_STORAGE_BUCKET,
                    }, ctx.scope.uid ?? 'system')
                    return okResult(ctx.scope, data)
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.update,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.UPDATE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(siteUpdateSchema, ctx.request)
                    const data = await rpc.siteUpsert(tenantId, input, ctx.scope.uid ?? 'system')
                    return okResult(ctx.scope, data)
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.delete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.DELETE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(siteDeleteSchema, ctx.request)
                    const site = await getSite(deps, tenantId, input.id)
                    const data = await rpc.siteDelete(tenantId, input.id, input.slug)
                    await cleanupSiteBuckets(deps, site)
                    return okResult(ctx.scope, { id: data.id })
                }),
        },
    ]
}
