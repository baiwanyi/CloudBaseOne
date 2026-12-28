/**
 * 站点公开面路由：按 slug 解析已发布内容与发布清单，供消费端与边缘渲染只读使用。
 * 复用约定：复用站点 DTO 白名单转换器 toSite/toPublishedPost/toBuild/toBuildPage 与公共公开守卫。
 * 关键约束：仅返回已发布内容与公开字段，剔除正文、objectKey、桶名与内部构建快照前缀；站点不存在返回 404。
 */
import { z } from 'zod'
import { SiteEndpoint } from '@packages/contracts'
import { parseBody, siteGetSchema } from './fields'
import type { SiteRpc } from '../../lib/sites/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, type ContentPayload } from '../../lib/response'
import { toBuild, toBuildPage, toPublishedPost, toSite } from '../../lib/sites/site-service'
import { requireTenant } from '../../middleware'
import { handleRoute, okResult, publicGuards, type ContentRoute } from '../shared'

const PUBLIC_PATHS = {
    resolve: '/sites/public/resolve',
    manifest: '/sites/public/manifest',
} as const

const slugSchema = z.string().regex(/^[a-z][a-z0-9-]{1,30}$/u, '站点 slug 不合法')
const resolveSchema = z.object({
    slug: slugSchema,
    path: z.string().trim().max(512).optional(),
})

/** 构造站点公开面路由 */
export function createSitePublicRoutes(rpc: SiteRpc): readonly ContentRoute[] {
    return [
        {
            method: 'POST',
            path: PUBLIC_PATHS.resolve,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.PUBLIC_RESOLVE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { slug, path } = parseBody(resolveSchema, ctx.request)
                    const value = await rpc.siteGet(tenantId, null, slug)
                    if (value === null) throw new ContentRequestError(404, 'NOT_FOUND', '站点不存在')
                    const site = toSite(value)
                    const posts = (await rpc.publishedPosts(tenantId, site.id, null, 100)).map(toPublishedPost)
                    const matched = path === undefined ? posts : posts.filter((item) => item.path === path)
                    const items = matched
                        .filter((item) => item.status === 'published' && item.visibility === 'public')
                        .map((item) => ({
                            publicId: item.publicId,
                            slug: item.slug,
                            title: item.title,
                            excerpt: item.excerpt,
                            path: item.path,
                            postType: item.postType,
                            publishedAt: item.publishedAt,
                        }))
                    return okResult(ctx.scope, {
                        site: { slug: site.slug, name: site.name, domain: site.domain },
                        path: path ?? null,
                        items,
                    })
                }),
        },
        {
            method: 'POST',
            path: PUBLIC_PATHS.manifest,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.PUBLIC_MANIFEST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { slug } = parseBody(siteGetSchema, ctx.request)
                    if (slug === undefined || slug === null) {
                        throw new ContentRequestError(400, 'PARAMS_INVALID', '缺少站点 slug')
                    }
                    const value = await rpc.siteGet(tenantId, null, slug)
                    if (value === null) throw new ContentRequestError(404, 'NOT_FOUND', '站点不存在')
                    const site = toSite(value)
                    const builds = await rpc.buildList(tenantId, site.id, 1)
                    if (builds.length === 0) throw new ContentRequestError(404, 'NOT_FOUND', '站点尚无发布构建')
                    const build = toBuild(builds[0])
                    const pages = (await rpc.buildPagesList(tenantId, build.id)).map(toBuildPage).map((page) => ({
                        path: page.path,
                        sizeBytes: page.sizeBytes,
                        checksum: page.checksum,
                        source: page.source,
                    }))
                    return okResult(ctx.scope, {
                        site: { slug: site.slug },
                        build: { id: build.id, status: build.status, publishedAt: build.publishedAt },
                        pages,
                    })
                }),
        },
    ]
}
