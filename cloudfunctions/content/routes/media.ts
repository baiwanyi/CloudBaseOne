/**
 * 媒体管理路由：登记、列表、详情、改名与删除云存储文件记录。
 * 复用约定：入参经 zod schema 校验，媒体记录经 RPC 访问 PG，访问链接经云存储端口签发。
 * 关键约束：删除时先按服务端记录取得云存储路径，成功删除云端文件后再清理数据库记录。
 */
import { PermissionCode } from '@packages/contracts'
import type { MediaItem } from '@packages/contracts'
import { mediaIdSchema, mediaListSchema, mediaRegisterSchema, mediaUpdateSchema, parseBody } from './fields'
import {
    CONTENT_ACTIONS,
    CONTENT_PATHS,
    adminGuards,
    handleRoute,
    okResult,
    type ContentRoute,
} from './shared'
import type { ContentRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { ContentStorage } from '../lib/storage'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, CONTENT_MESSAGES, type ContentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const MEDIA_URL_TTL_SECONDS = 600

async function signMedia(item: MediaItem, storage: ContentStorage): Promise<MediaItem> {
    if (item.fileKey.length === 0) return item
    return { ...item, url: await storage.createSignedUrl(item.fileKey, MEDIA_URL_TTL_SECONDS) }
}

export function createMediaRoutes(
    rpc: ContentRpc,
    storage: ContentStorage,
    store: SessionAuthStore,
): readonly ContentRoute[] {
    const readGuards = () => adminGuards(store, PermissionCode.CONTENT_READ)
    const writeGuards = () => adminGuards(store, PermissionCode.CONTENT_UPDATE)

    return [
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> => handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaList, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { limit, offset, mimeType } = parseBody(mediaListSchema, ctx.request)
                const rows = await rpc.mediaList(tenantId, limit, offset, mimeType ?? '')
                const items = await Promise.all(rows.map((item) => signMedia(item, storage)))
                return okResult(ctx.scope, { items }, CONTENT_ACTIONS.adminMediaList)
            }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaGet,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> => handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaGet, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { id } = parseBody(mediaIdSchema, ctx.request)
                const item = await rpc.mediaGet(tenantId, id)
                if (item === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                return okResult(ctx.scope, { item: await signMedia(item, storage) }, CONTENT_ACTIONS.adminMediaGet)
            }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaRegister,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> => handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaRegister, async () => {
                const tenantId = requireTenant(ctx.scope)
                const input = parseBody(mediaRegisterSchema, ctx.request)
                const id = await rpc.mediaRegister(tenantId, input, ctx.scope.uid ?? '')
                if (id === null) throw new ContentRequestError(500, 'INTERNAL_ERROR', CONTENT_MESSAGES.internal)
                return okResult(ctx.scope, { id }, CONTENT_ACTIONS.adminMediaRegister)
            }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaUpdate,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> => handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaUpdate, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { id, title } = parseBody(mediaUpdateSchema, ctx.request)
                const updated = await rpc.mediaUpdate(tenantId, id, title)
                if (updated === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                return okResult(ctx.scope, { id: updated }, CONTENT_ACTIONS.adminMediaUpdate)
            }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaDelete,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> => handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaDelete, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { id } = parseBody(mediaIdSchema, ctx.request)
                const item = await rpc.mediaGet(tenantId, id)
                if (item === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                if (item.fileKey.length > 0) await storage.deleteFile(item.fileKey)
                const deleted = await rpc.mediaDelete(tenantId, id)
                if (deleted === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                return okResult(ctx.scope, { id: deleted.id }, CONTENT_ACTIONS.adminMediaDelete)
            }),
        },
    ]
}
