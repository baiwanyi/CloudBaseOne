/**
 * 营销域顾客态路由：接龙活动解析/报名/本人记录与代理商入网/业绩看板。
 * 复用约定：复用 collection_participant_apply 与 mall_customer_* RPC，身份由 scene_token 推导。
 * 关键约束：内容安全检测前置且命中不回显敏感词原文；代理商以 openid 业务身份入网，不写 tenant_user。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { SceneCustomerError, type SceneCustomerVerifier } from '@packages/fn'
import { handleRoute, MARKETING_PATHS, publicGuards, type MarketingRoute } from './shared'
import type { MarketingRpc } from '../lib/rpc'
import { MarketingRequestError, okResult, type MarketingPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const authSchema = z.object({
    sceneToken: z.string().regex(/^[a-f0-9]{64}$/u, '场景令牌格式不合法'),
    wxLoginCode: z.string().trim().min(1).max(128),
})
const collectionResolveSchema = authSchema.extend({
    sceneCode: z.string().trim().regex(/^[A-Za-z0-9_-]{4,32}$/u).optional(),
})
const collectionSubmitSchema = authSchema.extend({
    activityId: z.number().int().positive(),
    amountCents: z.number().int().positive(),
    buyerName: z.string().trim().min(1).max(64),
    buyerMobile: z.string().trim().regex(/^1\d{10}$/u, '手机号格式不合法'),
})
const agentApplySchema = authSchema.extend({
    name: z.string().trim().min(1).max(64),
    phone: z.string().trim().regex(/^1\d{10}$/u, '手机号格式不合法').optional(),
})

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    rawBody: string,
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new MarketingRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}

async function requireCustomer(
    verifier: SceneCustomerVerifier,
    tenantId: number,
    input: { sceneToken: string; wxLoginCode: string },
) {
    try {
        return await verifier({ tenantId, sceneToken: input.sceneToken, wxLoginCode: input.wxLoginCode })
    } catch (error) {
        if (error instanceof SceneCustomerError) {
            throw new MarketingRequestError(error.status, error.code, error.message)
        }
        throw error
    }
}

async function assertContentSafe(rpc: Pick<MarketingRpc, 'sensitiveCheck'>, tenantId: number, text: string): Promise<void> {
    const result = await rpc.sensitiveCheck(tenantId, text)
    if (result.level === 'BLOCK') {
        throw new MarketingRequestError(400, 'CONTENT_BLOCKED', '提交内容未通过安全检测')
    }
}

export function createCustomerRoutes(
    rpc: Pick<
        MarketingRpc,
        | 'collectionActivityList'
        | 'collectionParticipantApply'
        | 'customerCollectionRecords'
        | 'customerAgentApply'
        | 'customerAgentDashboard'
        | 'sensitiveCheck'
    >,
    verifier: SceneCustomerVerifier,
): readonly MarketingRoute[] {
    const guards = publicGuards()
    return [
        {
            method: 'POST',
            path: MARKETING_PATHS.customerCollectionResolve,
            guards,
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, 'public.collection.resolve', async () => {
                    const input = parseBody(collectionResolveSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const items = await rpc.collectionActivityList(customer.tenantId)
                    return okResult(ctx.scope, { items, sceneToken: input.sceneToken }, 'public.collection.resolve')
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.customerCollectionSubmit,
            guards,
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, 'public.collection.submit', async () => {
                    const input = parseBody(collectionSubmitSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    await assertContentSafe(rpc, customer.tenantId, `${input.buyerName} ${input.buyerMobile}`)
                    const data = await rpc.collectionParticipantApply(customer.tenantId, {
                        activityId: input.activityId,
                        customerId: customer.customerId,
                        amountCents: input.amountCents,
                    })
                    return okResult(ctx.scope, data, 'public.collection.submit')
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.customerCollectionRecords,
            guards,
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, 'public.collection.myRecords', async () => {
                    const input = parseBody(authSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const items = await rpc.customerCollectionRecords(customer.tenantId, customer.customerId)
                    return okResult(ctx.scope, { items }, 'public.collection.myRecords')
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.customerAgentApply,
            guards,
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, 'public.agent.apply', async () => {
                    const input = parseBody(agentApplySchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    await assertContentSafe(rpc, customer.tenantId, input.name)
                    const data = await rpc.customerAgentApply(
                        customer.tenantId,
                        customer.openid,
                        input.name,
                        input.phone ?? null,
                    )
                    return okResult(ctx.scope, data, 'public.agent.apply')
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.customerAgentResolve,
            guards,
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, 'public.agent.resolve', async () => {
                    const input = parseBody(authSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.customerAgentDashboard(customer.tenantId, customer.openid)
                    return okResult(ctx.scope, { item: data }, 'public.agent.resolve')
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.customerAgentDashboard,
            guards,
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, 'public.agent.dashboard', async () => {
                    const input = parseBody(authSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.customerAgentDashboard(customer.tenantId, customer.openid)
                    return okResult(ctx.scope, { item: data }, 'public.agent.dashboard')
                }),
        },
    ]
}
