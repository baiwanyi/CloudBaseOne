/**
 * 页面独立上传路由：签发私有桶预签名直传地址、校验页面包并写入 /p/{publicId}。
 * 复用约定：包校验复用 package-guard，对象写入与快照同步复用 publish-service。
 * 关键约束：仅页面类型可独立上传；默认拒绝相对资源路径，injectBase 需管理员显式勾选。
 */
import { SiteEndpoint } from '@packages/contracts'
import { parseBody, pageCreateUploadSchema, pagePublishSchema } from './fields'
import { handleRoute, SITE_PATHS, writeGuards, type ContentRoute } from './shared'
import type { SessionAuthStore } from '../../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, okResult, type ContentPayload } from '../../lib/response'
import { SITE_LIMITS } from '../../lib/sites/config'
import { validatePagePackage } from '../../lib/sites/package-guard'
import { publishUploadedPage } from '../../lib/sites/publish-service'
import { getSite, toContent, type SiteDeps } from '../../lib/sites/site-service'
import { requireTenant } from '../../middleware'

export function createPageRoutes(deps: SiteDeps, store: SessionAuthStore): readonly ContentRoute[] {
    const { rpc, storage } = deps
    return [
        {
            method: 'POST',
            path: SITE_PATHS.pagesCreateUpload,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.PAGES_CREATE_UPLOAD, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(pageCreateUploadSchema, ctx.request)
                    const site = await getSite(deps, tenantId, input.siteId)
                    const value = await rpc.contentGet(tenantId, site.id, input.publicId)
                    if (value === null) throw new ContentRequestError(404, 'NOT_FOUND', '页面未关联到站点')
                    const content = toContent(value)
                    if (content.contentType !== 'page') throw new ContentRequestError(400, 'SITE_PAGE_ONLY', '仅页面支持独立上传')
                    if (input.sizeBytes > SITE_LIMITS.pagePackageMaxBytes) {
                        throw new ContentRequestError(400, 'SITE_BUILD_LIMIT_EXCEEDED', '页面包超过大小上限')
                    }
                    const packageKey = `pages-releases/${site.id}/${input.publicId}/${Date.now()}.zip`
                    const signed = await storage.privateSignedUploadUrl(site.id, packageKey)
                    return okResult(ctx.scope, {
                        publicId: input.publicId, packageKey, signedUrl: signed.signedUrl, token: signed.token,
                    })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.pagesPublish,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.PAGES_PUBLISH, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(pagePublishSchema, ctx.request)
                    const site = await getSite(deps, tenantId, input.siteId)
                    const value = await rpc.contentGet(tenantId, site.id, input.publicId)
                    if (value === null) throw new ContentRequestError(404, 'NOT_FOUND', '页面未关联到站点')
                    const content = toContent(value)
                    if (content.contentType !== 'page') throw new ContentRequestError(400, 'SITE_PAGE_ONLY', '仅页面支持独立上传')
                    const bytes = await storage.privateDownload(site.id, input.packageKey)
                    const pkg = validatePagePackage(
                        bytes, SITE_LIMITS.pagePackageMaxBytes, SITE_LIMITS.templateMaxFiles,
                        input.injectBase, input.publicId,
                    )
                    const result = await publishUploadedPage(
                        deps, tenantId, site, content, pkg.html, pkg.assets, input.packageKey,
                        ctx.scope.uid ?? 'system',
                    )
                    return okResult(ctx.scope, result)
                }),
        },
    ]
}
