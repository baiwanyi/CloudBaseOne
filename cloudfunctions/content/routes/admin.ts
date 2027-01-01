/**
 * 管理面路由：内容的列表、详情、新建/编辑、删除、发布与分类读取。
 * 复用约定：入参经 zod schema 校验，经 RPC 端口访问 PG，会话权限由守卫统一校验。
 * 关键约束：管理写操作要求 content:update 权限，租户由 body 强制注入，删除/发布空结果返回 404。
 */
import { PermissionCode } from '@packages/contracts'
import {
    adminGetSchema,
    adminListSchema,
    idSchema,
    parseBody,
    publishSchema,
    termIdSchema,
    termUpsertSchema,
    termsSchema,
    upsertSchema,
} from './fields'
import { CONTENT_ACTIONS, CONTENT_PATHS, adminGuards, handleRoute, okResult, type ContentRoute } from './shared'
import type { ContentRpc } from '../lib/rpc'
import type { SiteUnpublishClient } from '../lib/site-unpublish'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { assertPostTypeRegistered, loadPostTypeRegistry } from '../lib/post-type-registry'
import { ContentRequestError, CONTENT_MESSAGES, type ContentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createAdminRoutes(rpc: ContentRpc, siteUnpublish: SiteUnpublishClient): readonly ContentRoute[] {
    const readGuards = () => adminGuards(PermissionCode.CONTENT_READ)
    const writeGuards = () => adminGuards(PermissionCode.CONTENT_UPDATE)

    return [
        {
            method: 'POST',
            path: CONTENT_PATHS.adminList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminList, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { postType, status, keyword, categoryId, sort, page, pageSize } = parseBody(
                        adminListSchema,
                        ctx.request,
                    )
                    assertPostTypeRegistered(await loadPostTypeRegistry(rpc, tenantId), postType)
                    const offset = (page - 1) * pageSize
                    const result = await rpc.adminList(
                        tenantId,
                        postType,
                        status ?? '',
                        pageSize,
                        offset,
                        keyword ?? '',
                        categoryId ?? 0,
                        sort ?? 'time_desc',
                    )
                    return okResult(ctx.scope, { ...result, page, pageSize }, CONTENT_ACTIONS.adminList)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminGet,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminGet, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { publicId } = parseBody(adminGetSchema, ctx.request)
                    const item = await rpc.adminGet(tenantId, publicId)
                    if (item === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    return okResult(ctx.scope, { item }, CONTENT_ACTIONS.adminGet)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminUpsert,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminUpsert, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(upsertSchema, ctx.request)
                    assertPostTypeRegistered(await loadPostTypeRegistry(rpc, tenantId), input.postType)
                    const result = await rpc.adminUpsert(tenantId, input)
                    if (result === null) throw new ContentRequestError(500, 'INTERNAL_ERROR', CONTENT_MESSAGES.internal)
                    if (input.status !== 'published' || input.visibility === 'private') {
                        await siteUnpublish.notifyUnpublish({ publicId: result.publicId })
                    }
                    return okResult(ctx.scope, result, CONTENT_ACTIONS.adminUpsert)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminDelete,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminDelete, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(idSchema, ctx.request)
                    const deleted = await rpc.adminDelete(tenantId, id)
                    if (deleted === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    await siteUnpublish.notifyUnpublish({ postId: id })
                    return okResult(ctx.scope, { id: deleted }, CONTENT_ACTIONS.adminDelete)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminPublish,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminPublish, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id, status } = parseBody(publishSchema, ctx.request)
                    const published = await rpc.adminPublish(tenantId, id, status)
                    if (published === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    if (status !== 'published') await siteUnpublish.notifyUnpublish({ postId: id })
                    return okResult(ctx.scope, { id: published, status }, CONTENT_ACTIONS.adminPublish)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminTerms,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminTerms, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { taxonomy, sort } = parseBody(termsSchema, ctx.request)
                    const items = await rpc.adminTerms(tenantId, taxonomy, sort ?? 'name_asc')
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.adminTerms)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminTermUpsert,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminTermUpsert, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(termUpsertSchema, ctx.request)
                    const id = await rpc.adminTermUpsert(tenantId, input)
                    if (id === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    return okResult(ctx.scope, { id }, CONTENT_ACTIONS.adminTermUpsert)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminTermDelete,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminTermDelete, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(termIdSchema, ctx.request)
                    const deleted = await rpc.adminTermDelete(tenantId, id)
                    if (deleted === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    return okResult(ctx.scope, { id: deleted }, CONTENT_ACTIONS.adminTermDelete)
                }),
        },
    ]
}
