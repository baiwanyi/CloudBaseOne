/**
 * 内容发现与审核路由：搜索热词、公告与小程序模块公开读取，敏感词、内容审核与风控告警管理。
 * 复用约定：字段经 zod 校验，数据经 DiscoveryRpc；公开面仅限流与租户解析，管理面按 content:read/update 守卫。
 * 关键约束：审核人与告警处理人由会话 uid 注入，不接受客户端伪造身份。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { ContentEndpoint, PermissionCode } from '@packages/contracts'
import { adminGuards, handleRoute, publicGuards, type ContentRoute } from './shared'
import type { DiscoveryRpc } from '../lib/discovery-rpc'
import { ContentRequestError, okResult, type ContentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const searchLogSchema = z.object({ keyword: z.string().trim().min(1).max(64) })
const hotWordSchema = z.object({ limit: z.number().int().min(1).max(50).default(10) })
const sensitiveUpsertSchema = z.object({
    word: z.string().trim().min(1).max(64),
    level: z.enum(['BLOCK', 'REVIEW']),
    status: z.union([z.literal(0), z.literal(1)]).optional(),
})
const sensitiveCheckSchema = z.object({ text: z.string().trim().min(1).max(4000) })
const auditListSchema = z.object({
    status: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})
const auditDecideSchema = z.object({
    id: z.number().int().positive(),
    status: z.union([z.literal(1), z.literal(2)]),
    reason: z.string().trim().max(256).nullable().optional(),
})
const alertListSchema = z.object({
    status: z.union([z.literal(0), z.literal(1)]).optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})
const alertHandleSchema = z.object({ id: z.number().int().positive() })

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new ContentRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}

export function createDiscoveryRoutes(rpc: DiscoveryRpc): readonly ContentRoute[] {
    return [
        {
            method: 'POST',
            path: '/public/search/log',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.PUBLIC_SEARCH_LOG, async () => {
                    const { keyword } = parseBody(searchLogSchema, ctx.request)
                    const data = await rpc.searchLog(requireTenant(ctx.scope), keyword)
                    return okResult(ctx.scope, data, ContentEndpoint.PUBLIC_SEARCH_LOG)
                }),
        },
        {
            method: 'POST',
            path: '/public/search/hot',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.PUBLIC_SEARCH_HOT, async () => {
                    const { limit } = parseBody(hotWordSchema, ctx.request)
                    const data = await rpc.hotWordList(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, ContentEndpoint.PUBLIC_SEARCH_HOT)
                }),
        },
        {
            method: 'POST',
            path: '/public/announcements',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.PUBLIC_ANNOUNCEMENTS, async () => {
                    const data = await rpc.announcementPublicList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, ContentEndpoint.PUBLIC_ANNOUNCEMENTS)
                }),
        },
        {
            method: 'POST',
            path: '/public/mini-program/items',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.PUBLIC_MINI_PROGRAM_ITEMS, async () => {
                    const data = await rpc.miniProgramItemList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, ContentEndpoint.PUBLIC_MINI_PROGRAM_ITEMS)
                }),
        },
        {
            method: 'POST',
            path: '/admin/sensitive/upsert',
            guards: adminGuards(PermissionCode.CONTENT_UPDATE),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.ADMIN_SENSITIVE_UPSERT, async () => {
                    const input = parseBody(sensitiveUpsertSchema, ctx.request)
                    const data = await rpc.sensitiveWordUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, ContentEndpoint.ADMIN_SENSITIVE_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: '/admin/sensitive/check',
            guards: adminGuards(PermissionCode.CONTENT_UPDATE),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.ADMIN_SENSITIVE_CHECK, async () => {
                    const { text } = parseBody(sensitiveCheckSchema, ctx.request)
                    const data = await rpc.sensitiveWordCheck(requireTenant(ctx.scope), text)
                    return okResult(ctx.scope, data, ContentEndpoint.ADMIN_SENSITIVE_CHECK)
                }),
        },
        {
            method: 'POST',
            path: '/admin/audit/list',
            guards: adminGuards(PermissionCode.CONTENT_READ),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.ADMIN_AUDIT_LIST, async () => {
                    const input = parseBody(auditListSchema, ctx.request)
                    const data = await rpc.contentAuditList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, ContentEndpoint.ADMIN_AUDIT_LIST)
                }),
        },
        {
            method: 'POST',
            path: '/admin/audit/decide',
            guards: adminGuards(PermissionCode.CONTENT_UPDATE),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.ADMIN_AUDIT_DECIDE, async () => {
                    const input = parseBody(auditDecideSchema, ctx.request)
                    const data = await rpc.contentAuditDecide(requireTenant(ctx.scope), {
                        ...input,
                        auditBy: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, ContentEndpoint.ADMIN_AUDIT_DECIDE)
                }),
        },
        {
            method: 'POST',
            path: '/admin/risk/alerts',
            guards: adminGuards(PermissionCode.CONTENT_READ),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.ADMIN_RISK_ALERTS, async () => {
                    const input = parseBody(alertListSchema, ctx.request)
                    const data = await rpc.riskAlertList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, ContentEndpoint.ADMIN_RISK_ALERTS)
                }),
        },
        {
            method: 'POST',
            path: '/admin/risk/alerts/handle',
            guards: adminGuards(PermissionCode.CONTENT_UPDATE),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.ADMIN_RISK_ALERTS_HANDLE, async () => {
                    const input = parseBody(alertHandleSchema, ctx.request)
                    const data = await rpc.riskAlertHandle(requireTenant(ctx.scope), {
                        ...input,
                        handledBy: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, ContentEndpoint.ADMIN_RISK_ALERTS_HANDLE)
                }),
        },
    ]
}
