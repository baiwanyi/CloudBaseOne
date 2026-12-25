/**
 * 公开面路由：租户内容的列表、详情与分类读取，仅返回已发布公开内容。
 * 复用约定：入参经 zod schema 校验，数据经 RPC 端口读取，响应由 okResult 构造。
 * 关键约束：公开读取的可见性由数据库 RPC 强制过滤，函数层不返回草稿或私有内容。
 */
import { detailSchema, listSchema, parseBody, termsSchema } from './fields'
import { CONTENT_ACTIONS, CONTENT_PATHS, handleRoute, okResult, publicGuards, type ContentRoute } from './shared'
import type { ContentRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, CONTENT_MESSAGES, type ContentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createPublicRoutes(rpc: ContentRpc): readonly ContentRoute[] {
    return [
        {
            method: 'POST',
            path: CONTENT_PATHS.publicList,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.publicList, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { postType, limit, offset } = parseBody(listSchema, ctx.request)
                    const items = await rpc.publicList(tenantId, postType, limit, offset)
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.publicList)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.publicDetail,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.publicDetail, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { postType, publicId } = parseBody(detailSchema, ctx.request)
                    const item = await rpc.publicDetail(tenantId, postType, publicId)
                    if (item === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    return okResult(ctx.scope, { item }, CONTENT_ACTIONS.publicDetail)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.publicTerms,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.publicTerms, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { taxonomy } = parseBody(termsSchema, ctx.request)
                    const items = await rpc.publicTerms(tenantId, taxonomy)
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.publicTerms)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.publicMenus,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.publicMenus, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const items = await rpc.menuPublicList(tenantId)
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.publicMenus)
                }),
        },
    ]
}
