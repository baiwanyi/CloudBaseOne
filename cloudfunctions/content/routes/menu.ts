/**
 * 菜单管理路由：读取、新建/编辑与删除数据库菜单项。
 * 复用约定：入参经 zod schema 校验，菜单数据经 RPC 访问 posts/postmeta，会话权限由守卫统一校验。
 * 关键约束：菜单写入要求 content:update 权限；空结果的编辑与删除返回 404。
 */
import { PermissionCode } from '@packages/contracts'
import { idSchema, menuUpsertSchema, parseBody } from './fields'
import { CONTENT_ACTIONS, CONTENT_PATHS, adminGuards, handleRoute, okResult, type ContentRoute } from './shared'
import type { ContentRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, CONTENT_MESSAGES, type ContentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createMenuRoutes(rpc: ContentRpc, store: SessionAuthStore): readonly ContentRoute[] {
    const readGuards = () => adminGuards(store, PermissionCode.CONTENT_READ)
    const writeGuards = () => adminGuards(store, PermissionCode.CONTENT_UPDATE)

    return [
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMenus,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMenus, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const items = await rpc.menuAdminList(tenantId)
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.adminMenus)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMenuUpsert,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMenuUpsert, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(menuUpsertSchema, ctx.request)
                    const id = await rpc.menuUpsert(tenantId, input)
                    if (id === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    return okResult(ctx.scope, { id }, CONTENT_ACTIONS.adminMenuUpsert)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMenuDelete,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMenuDelete, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(idSchema, ctx.request)
                    const deleted = await rpc.menuDelete(tenantId, id)
                    if (deleted === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    return okResult(ctx.scope, { id: deleted }, CONTENT_ACTIONS.adminMenuDelete)
                }),
        },
    ]
}
