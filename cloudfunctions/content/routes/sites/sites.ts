/**
 * 站点管理路由：唯一站点读取（缺失时自动初始化）与站点配置更新。
 * 复用约定：字段经 zod 校验，数据经 SiteRpc 读写，站点由租户唯一 active 站点承载。
 * 关键约束：current 首次访问时以 slug=main 与默认存储桶自动建站；更新仅作用于唯一站点。
 */
import { SiteEndpoint } from '@packages/contracts'
import type { SiteDetail } from '@packages/contracts'
import { parseBody, siteUpdateSchema } from './fields'
import { handleRoute, readGuards, SITE_PATHS, writeGuards, type ContentRoute } from './shared'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, okResult, type ContentPayload } from '../../lib/response'
import { toBuild, toSite, toTemplate, type SiteDeps } from '../../lib/sites/site-service'
import { requireTenant } from '../../middleware'

const SINGLE_SITE_SLUG = 'main'

/** 读取租户唯一站点详情；站点缺失时以默认配置初始化 */
async function loadSiteDetail(deps: SiteDeps, tenantId: number, operator: string): Promise<SiteDetail> {
    if (await deps.rpc.siteGet(tenantId) === null) {
        await deps.rpc.siteUpsert(tenantId, {
            slug: SINGLE_SITE_SLUG,
            name: '主站点',
            bucket: deps.config.storageBucket,
            privateBucket: deps.config.storageBucket,
        }, operator)
    }
    const site = toSite(await deps.rpc.siteGet(tenantId))
    const activeValue = site.activeTemplateId === null
        ? null
        : await deps.rpc.templateGet(tenantId, site.activeTemplateId)
    const currentValue = site.currentBuildId === null
        ? null
        : await deps.rpc.buildGet(tenantId, site.currentBuildId)
    return {
        ...site,
        pendingUnpublishCount: await deps.rpc.pendingUnpublishCount(tenantId, site.id),
        activeTemplate: activeValue === null ? null : toTemplate(activeValue),
        currentBuild: currentValue === null ? null : toBuild(currentValue),
    }
}

export function createSiteRoutes(deps: SiteDeps): readonly ContentRoute[] {
    return [
        {
            method: 'POST',
            path: SITE_PATHS.current,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.CURRENT, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const detail = await loadSiteDetail(deps, tenantId, ctx.scope.uid ?? 'system')
                    return okResult(ctx.scope, { item: detail })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.update,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.UPDATE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(siteUpdateSchema, ctx.request)
                    const siteValue = await deps.rpc.siteGet(tenantId)
                    if (siteValue === null) throw new ContentRequestError(404, 'NOT_FOUND', '站点不存在')
                    const data = await deps.rpc.siteUpsert(
                        tenantId,
                        { ...input, id: toSite(siteValue).id },
                        ctx.scope.uid ?? 'system',
                    )
                    return okResult(ctx.scope, data)
                }),
        },
    ]
}
