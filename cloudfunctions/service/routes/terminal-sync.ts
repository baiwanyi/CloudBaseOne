/**
 * 终端离线健康检查与分级同步路由：草稿状态/审批与同步事件推送/查询。
 * 复用约定：复用 offline_draft_* 与 sync_event_* RPC，守卫沿用 notify:read / notify:update。
 * 关键约束：client_event_id 幂等；审批身份由会话 uid 注入，强一致/可延迟/只读由服务端 sync_level 约束。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { handleRoute, readGuards, writeGuards, type ServiceRoute } from './shared'
import type { OfflineRpc } from './offline'
import { ServiceRequestError, okResult, type ServicePayload } from '../lib/response'
import { requireTenant } from '../middleware'

export const TERMINAL_SYNC_PATHS = {
    businessOfflineHealth: '/business/offline/health',
    businessOfflineDraftStatus: '/business/offline/draft-status',
    businessOfflineSyncDraft: '/business/offline/sync-draft',
    adminOfflineApprove: '/admin/offline/approve',
    businessSyncPush: '/business/sync/push',
    businessSyncStatus: '/business/sync/status',
} as const

const emptySchema = z.object({})
const limitSchema = z.object({ limit: z.number().int().min(1).max(100).default(50) })
const submitSchema = z.object({
    clientEventId: z.string().trim().min(1).max(128),
    payload: z.record(z.string(), z.unknown()).default({}),
})
const approveSchema = z.object({
    id: z.number().int().positive(),
    storeManagerUid: z.string().trim().min(1).max(128),
    financeUid: z.string().trim().min(1).max(128),
})
const syncPushSchema = z.object({
    entityType: z.enum(['ORDER', 'PRODUCT', 'STOCK', 'MEMBER', 'PRICE']),
    entityId: z.number().int().positive(),
    syncLevel: z.enum(['STRONG', 'DELAYED', 'READONLY']),
    payload: z.record(z.string(), z.unknown()).default({}),
})
const syncStatusSchema = z.object({ status: z.union([z.literal(0), z.literal(1), z.literal(2)]).nullable().optional() })

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    rawBody: string,
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new ServiceRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}

export function createTerminalSyncRoutes(
    rpc: OfflineRpc,
    credentialKey: string | null,
): readonly ServiceRoute[] {
    return [
        {
            method: 'POST',
            path: TERMINAL_SYNC_PATHS.businessOfflineHealth,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'business.offline.health', async () => {
                    parseBody(emptySchema, ctx.request.rawBody)
                    return okResult(ctx.scope, {
                        healthy: true,
                        requiresOffline: false,
                        credentialKey,
                        checkedAt: new Date().toISOString(),
                    }, 'business.offline.health')
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_SYNC_PATHS.businessOfflineDraftStatus,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'business.offline.draftStatus', async () => {
                    const { limit } = parseBody(limitSchema, ctx.request.rawBody)
                    const data = await rpc.list(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, 'business.offline.draftStatus')
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_SYNC_PATHS.businessOfflineSyncDraft,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'business.offline.syncDraft', async () => {
                    const input = parseBody(submitSchema, ctx.request.rawBody)
                    const data = await rpc.submit(requireTenant(ctx.scope), {
                        ...input,
                        operator: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, 'business.offline.syncDraft')
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_SYNC_PATHS.adminOfflineApprove,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'admin.offline.approve', async () => {
                    const input = parseBody(approveSchema, ctx.request.rawBody)
                    if (input.storeManagerUid === input.financeUid) {
                        throw new ServiceRequestError(400, 'PARAMS_INVALID', '店长核对与财务复核不得为同一人员')
                    }
                    const data = await rpc.approveDual(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, 'admin.offline.approve')
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_SYNC_PATHS.businessSyncPush,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'business.sync.push', async () => {
                    const input = parseBody(syncPushSchema, ctx.request.rawBody)
                    const data = await rpc.syncPush(requireTenant(ctx.scope), {
                        ...input,
                        operator: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, 'business.sync.push')
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_SYNC_PATHS.businessSyncStatus,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'business.sync.status', async () => {
                    const { status } = parseBody(syncStatusSchema, ctx.request.rawBody)
                    const data = await rpc.syncStatus(requireTenant(ctx.scope), status ?? null)
                    return okResult(ctx.scope, data, 'business.sync.status')
                }),
        },
    ]
}
