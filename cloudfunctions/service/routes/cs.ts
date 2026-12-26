/**
 * 智能客服路由：顾客会话与消息、管理端题库/会话/消息查询与内部题库维护。
 * 复用约定：入参经 zod 校验，数据经 CsRpc；公开面仅限流与租户，管理面沿用服务域读权限，内部面按内部密钥。
 * 关键约束：三级路由 FAQ → AI → 人工由服务端重算，会话配额与 AI 调用留痕在数据库事务内完成。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { CsEndpoint } from '@packages/contracts'
import { handleRoute, internalGuards, publicGuards, readGuards, type ServiceRoute } from './shared'
import type { CsRpc } from '../lib/cs-rpc'
import { ServiceRequestError, okResult, type ServicePayload } from '../lib/response'
import { requireTenant } from '../middleware'

const sessionOpenSchema = z.object({
    customerId: z.number().int().positive().nullable().optional(),
    channel: z.enum(['MINI_PROGRAM', 'WEB', 'WECHAT_CS']).optional(),
    dailyQuota: z.number().int().min(1).max(100000).optional(),
    context: z.record(z.string(), z.unknown()).optional(),
})
const messageAppendSchema = z.object({
    sessionId: z.number().int().positive(),
    content: z.string().trim().min(1).max(4000),
    sender: z.enum(['CUSTOMER', 'BOT', 'AGENT']).optional(),
})
const sessionListSchema = z.object({ limit: z.number().int().min(1).max(100).default(50) })
const messageListSchema = z.object({ sessionId: z.number().int().positive() })
const faqUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    question: z.string().trim().min(1).max(256),
    answer: z.string().trim().min(1).max(4000),
    keywords: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
    status: z.union([z.literal(0), z.literal(1)]).optional(),
})

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new ServiceRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}

export function createCsRoutes(rpc: CsRpc): readonly ServiceRoute[] {
    return [
        {
            method: 'POST',
            path: '/public/cs/session/open',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, CsEndpoint.PUBLIC_SESSION_OPEN, async () => {
                    const input = parseBody(sessionOpenSchema, ctx.request)
                    const data = await rpc.sessionOpen(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CsEndpoint.PUBLIC_SESSION_OPEN)
                }),
        },
        {
            method: 'POST',
            path: '/public/cs/message/append',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, CsEndpoint.PUBLIC_MESSAGE_APPEND, async () => {
                    const input = parseBody(messageAppendSchema, ctx.request)
                    const data = await rpc.messageAppend(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CsEndpoint.PUBLIC_MESSAGE_APPEND)
                }),
        },
        {
            method: 'POST',
            path: '/admin/cs/faq/list',
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, CsEndpoint.ADMIN_FAQ_LIST, async () => {
                    const data = await rpc.faqList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, CsEndpoint.ADMIN_FAQ_LIST)
                }),
        },
        {
            method: 'POST',
            path: '/admin/cs/sessions',
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, CsEndpoint.ADMIN_SESSIONS, async () => {
                    const { limit } = parseBody(sessionListSchema, ctx.request)
                    const data = await rpc.sessionList(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, CsEndpoint.ADMIN_SESSIONS)
                }),
        },
        {
            method: 'POST',
            path: '/admin/cs/messages',
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, CsEndpoint.ADMIN_MESSAGES, async () => {
                    const { sessionId } = parseBody(messageListSchema, ctx.request)
                    const data = await rpc.messageList(requireTenant(ctx.scope), sessionId)
                    return okResult(ctx.scope, data, CsEndpoint.ADMIN_MESSAGES)
                }),
        },
        {
            method: 'POST',
            path: '/internal/cs/faq/upsert',
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, CsEndpoint.INTERNAL_FAQ_UPSERT, async () => {
                    const input = parseBody(faqUpsertSchema, ctx.request)
                    const data = await rpc.faqUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, CsEndpoint.INTERNAL_FAQ_UPSERT)
                }),
        },
    ]
}
