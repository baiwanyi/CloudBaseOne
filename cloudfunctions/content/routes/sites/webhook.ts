/**
 * 站点发布 webhook：外部 CI 经服务间令牌触发生成快照并差异发布。
 * 复用约定：生成与发布核心复用 site-service 与 publish-service，守卫复用 internalGuards。
 * 关键约束：必须提供 x-site-internal-token 且来源命中 CIDR；站点不存在返回 404；发布失败由发布服务补偿。
 */
import { z } from 'zod'
import { SiteEndpoint } from '@packages/contracts'
import { parseBody } from './fields'
import { handleRoute, internalGuards, SITE_PATHS, type ContentRoute } from './shared'
import type { SiteDeps } from '../../lib/sites/site-service'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, okResult, type ContentPayload } from '../../lib/response'
import { publishBuild } from '../../lib/sites/publish-service'
import { generateSnapshot, toSite } from '../../lib/sites/site-service'
import { requireTenant } from '../../middleware'

const webhookSchema = z.object({
    slug: z.string().regex(/^[a-z][a-z0-9-]{1,30}$/u, '站点 slug 不合法'),
})

/** 构造站点发布 webhook 路由 */
export function createSiteWebhookRoutes(deps: SiteDeps): readonly ContentRoute[] {
    return [
        {
            method: 'POST',
            path: SITE_PATHS.webhookPublish,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.WEBHOOK_PUBLISH, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { slug } = parseBody(webhookSchema, ctx.request)
                    const value = await deps.rpc.siteGet(tenantId, null, slug)
                    if (value === null) throw new ContentRequestError(404, 'NOT_FOUND', '站点不存在')
                    const site = toSite(value)
                    const { buildId } = await generateSnapshot(deps, tenantId, site, ctx.scope.uid ?? 'system')
                    const build = await publishBuild(deps, tenantId, site, buildId)
                    return okResult(ctx.scope, { build })
                }),
        },
    ]
}
