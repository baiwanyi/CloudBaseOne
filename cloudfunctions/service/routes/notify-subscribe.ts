/**
 * 小程序订阅消息授权路由：服务端下发模板白名单并记录 accept/reject/ban 三态。
 * 复用约定：模板与授权记录复用 notify_template_config 与 mini_subscribe_consent，身份由 scene_token 推导。
 * 关键约束：端侧不持模板密钥；ban 不再提示且不重试；授权记录按 (tenant_id, customer_id, template_id) 幂等。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { SceneCustomerError, type RpcCaller, type SceneCustomerVerifier } from '@packages/fn'
import { handleRoute, publicGuards, type ServiceRoute } from './shared'
import { ServiceRequestError, okResult, type ServicePayload } from '../lib/response'
import { requireTenant } from '../middleware'

const templatesSchema = z.object({})
const recordSchema = z.object({
    sceneToken: z.string().regex(/^[a-f0-9]{64}$/u, '场景令牌格式不合法'),
    wxLoginCode: z.string().trim().min(1).max(128),
    templateId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,128}$/u, '模板标识不合法'),
    status: z.enum(['accept', 'reject', 'ban']),
})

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

export function createNotifySubscribeRoutes(
    callRpc: RpcCaller,
    verifier: SceneCustomerVerifier,
): readonly ServiceRoute[] {
    const guards = publicGuards()
    return [
        {
            method: 'POST',
            path: '/public/notify/templates',
            guards,
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'public.notify.templates', async () => {
                    parseBody(templatesSchema, ctx.request.rawBody)
                    const items = await callRpc('mini_subscribe_templates', {
                        p_tenant_id: requireTenant(ctx.scope),
                    })
                    return okResult(ctx.scope, { items }, 'public.notify.templates')
                }),
        },
        {
            method: 'POST',
            path: '/public/notify/subscribe-record',
            guards,
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'public.notify.subscribe-record', async () => {
                    const input = parseBody(recordSchema, ctx.request.rawBody)
                    let customer: Awaited<ReturnType<SceneCustomerVerifier>>
                    try {
                        customer = await verifier({
                            tenantId: requireTenant(ctx.scope),
                            sceneToken: input.sceneToken,
                            wxLoginCode: input.wxLoginCode,
                        })
                    } catch (error) {
                        if (error instanceof SceneCustomerError) {
                            throw new ServiceRequestError(error.status, error.code, error.message)
                        }
                        throw error
                    }
                    const value = await callRpc('mini_subscribe_consent_upsert', {
                        p_tenant_id: customer.tenantId,
                        p_customer_id: customer.customerId,
                        p_template_id: input.templateId,
                        p_status: input.status,
                    })
                    if (typeof value === 'object' && value !== null && 'ok' in value && value.ok === false) {
                        throw new ServiceRequestError(400, 'CONSENT_INVALID', '订阅授权记录不合法')
                    }
                    return okResult(ctx.scope, value, 'public.notify.subscribe-record')
                }),
        },
    ]
}
