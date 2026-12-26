/**
 * 通知路由：模板列表/保存、记录列表、失败重试、待发送派发与内部发送端点。
 * 复用约定：入参经 zod 校验，读用 notify:read、写用 notify:update，内部发送用 SERVICE_INTERNAL_KEY；操作人/租户由会话推导。
 * 关键约束：模板保存版本自增；仅失败记录可重试；派发与内部发送按模板渠道推进 PENDING 记录，订阅消息经注入的发送器。
 */
import { dispatchSchema, internalNotifySendSchema, parseBody, recordIdSchema, recordListSchema, templateUpsertSchema } from './fields'
import { handleRoute, internalGuards, readGuards, SERVICE_PATHS, writeGuards, type ServiceRoute } from './shared'
import type { ServiceRpc } from '../lib/rpc'
import type { SubscriptionSender } from '../lib/wechat-subscribe'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { NotifyEndpoint } from '../../../modules/notify/notify.contracts'
import { dispatchPendingRecords, sendInternalNotification } from '../lib/dispatch'
import { okResult, type ServicePayload } from '../lib/response'
import { requireTenant } from '../middleware'

export interface NotifyRouteDeps {
    /** 订阅消息发送器；小程序凭据未配置时为 null，订阅记录会标记 FAILED */
    readonly subscriptionSender?: SubscriptionSender | null
}

export function createNotifyRoutes(rpc: ServiceRpc, deps: NotifyRouteDeps = {}): readonly ServiceRoute[] {
    const sender = deps.subscriptionSender ?? null
    return [
        {
            method: 'POST',
            path: SERVICE_PATHS.templatesList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, NotifyEndpoint.TEMPLATES_LIST, async () => {
                    const data = await rpc.templateList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, NotifyEndpoint.TEMPLATES_LIST)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.templatesUpsert,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, NotifyEndpoint.TEMPLATES_UPSERT, async () => {
                    const input = parseBody(templateUpsertSchema, ctx.request)
                    const data = await rpc.templateUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, NotifyEndpoint.TEMPLATES_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.recordsList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, NotifyEndpoint.RECORDS_LIST, async () => {
                    const input = parseBody(recordListSchema, ctx.request)
                    const data = await rpc.recordList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, NotifyEndpoint.RECORDS_LIST)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.recordsRetry,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, NotifyEndpoint.RECORDS_RETRY, async () => {
                    const { id } = parseBody(recordIdSchema, ctx.request)
                    const data = await rpc.recordRetry(requireTenant(ctx.scope), id)
                    return okResult(ctx.scope, data, NotifyEndpoint.RECORDS_RETRY)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.recordsDispatch,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, NotifyEndpoint.RECORDS_DISPATCH, async () => {
                    const { limit } = parseBody(dispatchSchema, ctx.request)
                    const data = await dispatchPendingRecords(rpc, requireTenant(ctx.scope), limit, sender)
                    return okResult(ctx.scope, data, NotifyEndpoint.RECORDS_DISPATCH)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.internalNotifySend,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, NotifyEndpoint.INTERNAL_SEND, async () => {
                    const input = parseBody(internalNotifySendSchema, ctx.request)
                    const data = await sendInternalNotification(rpc, requireTenant(ctx.scope), input, sender)
                    return okResult(ctx.scope, data, NotifyEndpoint.INTERNAL_SEND)
                }),
        },
    ]
}
