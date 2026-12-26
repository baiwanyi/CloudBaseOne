/**
 * 场景代理与接龙路由：场景访问统计、小程序码、代理商与计佣提现、接龙与专属报价。
 * 复用约定：入参经 zod 校验，数据经 MarketingRpc；公开面仅限流与租户，管理面用 promotion:read/manage。
 * 关键约束：访客标识为脱敏哈希，审核与计佣身份由服务端注入，计佣与接龙支付成功均幂等。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { handleRoute, MARKETING_PATHS, publicGuards, readGuards, writeGuards, type MarketingRoute } from './shared'
import type { MarketingRpc } from '../lib/rpc'
import { MarketingEndpoint } from '../../../modules/marketing/marketing.contracts'
import { MarketingRequestError, okResult, type MarketingPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const sceneVisitSchema = z.object({
    sceneCode: z.string().trim().regex(/^[A-Za-z0-9_-]{4,32}$/u),
    visitorKey: z.string().trim().regex(/^[A-Za-z0-9_-]{8,64}$/u),
    storeId: z.number().int().positive().optional(),
})
const quoteGetSchema = z.object({ sceneCode: z.string().trim().regex(/^[A-Za-z0-9_-]{4,32}$/u), customerId: z.number().int().positive() })
const storeIdSchema = z.object({ storeId: z.number().int().positive() })
const statsSchema = z.object({ limit: z.number().int().min(1).max(100).default(30) })
const codeUpsertSchema = z.object({
    sceneCode: z.string().trim().regex(/^[A-Za-z0-9_-]{4,32}$/u),
    codeType: z.enum(['MERCHANT_HOME', 'CUSTOMER_QUOTE', 'AGENT_SCENE', 'COLLECTION', 'MALL']),
    bizId: z.number().int().positive().nullable().optional(),
    status: z.union([z.literal(0), z.literal(1)]).optional(),
})
const levelUpsertSchema = z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9_-]{2,32}$/u),
    name: z.string().trim().min(1).max(64),
    minSalesCents: z.number().int().min(0).optional(),
    commissionRateMilli: z.number().int().min(0).max(1000),
    status: z.union([z.literal(0), z.literal(1)]).optional(),
})
const agentUpsertSchema = z.object({
    agentNo: z.string().trim().regex(/^[A-Za-z0-9_-]{2,32}$/u),
    name: z.string().trim().min(1).max(64),
    phone: z.string().trim().max(32).nullable().optional(),
    levelId: z.number().int().positive().nullable().optional(),
    status: z.union([z.literal(0), z.literal(1)]).optional(),
})
const orderIdSchema = z.object({ orderId: z.number().int().positive() })
const withdrawAuditSchema = z.object({ id: z.number().int().positive(), approved: z.boolean() })
const collectionUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    title: z.string().trim().min(1).max(128),
    description: z.string().trim().max(1000).optional(),
    targetAmountCents: z.number().int().min(0).optional(),
    startAt: z.string().trim().min(1).max(40),
    endAt: z.string().trim().min(1).max(40),
    status: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
})
const participantSchema = z.object({
    activityId: z.number().int().positive(),
    customerId: z.number().int().positive(),
    amountCents: z.number().int().positive(),
})
const quoteUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    sceneCode: z.string().trim().regex(/^[A-Za-z0-9_-]{4,32}$/u),
    customerId: z.number().int().positive(),
    title: z.string().trim().min(1).max(128),
    discountPolicy: z.enum(['DISALLOWED', 'SPECIFIC_COUPONS', 'ALLOW_ALL']).optional(),
    allowedCouponIds: z.array(z.number().int().positive()).max(50).optional(),
    validUntil: z.string().trim().min(1).max(40),
    items: z
        .array(
            z.object({
                skuId: z.number().int().positive(),
                priceCents: z.number().int().min(0),
                quantity: z.number().int().min(1).max(999).optional(),
            }),
        )
        .max(50),
})

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new MarketingRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}

export function createGrowthRoutes(rpc: MarketingRpc): readonly MarketingRoute[] {
    return [
        {
            method: 'POST',
            path: MARKETING_PATHS.publicSceneVisit,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.PUBLIC_SCENE_VISIT, async () => {
                    const input = parseBody(sceneVisitSchema, ctx.request)
                    const data = await rpc.sceneVisitLogAdd(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MarketingEndpoint.PUBLIC_SCENE_VISIT)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.publicQuoteGet,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.PUBLIC_QUOTE_GET, async () => {
                    const input = parseBody(quoteGetSchema, ctx.request)
                    const data = await rpc.customerQuoteGet(
                        requireTenant(ctx.scope),
                        input.sceneCode,
                        input.customerId,
                    )
                    return okResult(ctx.scope, data, MarketingEndpoint.PUBLIC_QUOTE_GET)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.publicMerchantProfile,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.PUBLIC_MERCHANT_PROFILE, async () => {
                    const { storeId } = parseBody(storeIdSchema, ctx.request)
                    const item = await rpc.merchantProfileGet(requireTenant(ctx.scope), storeId)
                    return okResult(ctx.scope, { item }, MarketingEndpoint.PUBLIC_MERCHANT_PROFILE)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.sceneStats,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.SCENE_STATS, async () => {
                    const { limit } = parseBody(statsSchema, ctx.request)
                    const data = await rpc.sceneDailyStatsList(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, MarketingEndpoint.SCENE_STATS)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.sceneCodes,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.SCENE_CODES, async () => {
                    const input = parseBody(codeUpsertSchema, ctx.request)
                    const data = await rpc.miniProgramCodeUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MarketingEndpoint.SCENE_CODES)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.agentLevels,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.AGENT_LEVELS, async () => {
                    const input = parseBody(levelUpsertSchema, ctx.request)
                    const data = await rpc.agentLevelUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MarketingEndpoint.AGENT_LEVELS)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.agents,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.AGENTS, async () => {
                    const input = parseBody(agentUpsertSchema, ctx.request)
                    const data = await rpc.agentUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MarketingEndpoint.AGENTS)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.agentCommissionApply,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.AGENT_COMMISSION_APPLY, async () => {
                    const { orderId } = parseBody(orderIdSchema, ctx.request)
                    const data = await rpc.agentCommissionApply(requireTenant(ctx.scope), orderId)
                    return okResult(ctx.scope, data, MarketingEndpoint.AGENT_COMMISSION_APPLY)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.agentWithdrawAudit,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.AGENT_WITHDRAW_AUDIT, async () => {
                    const input = parseBody(withdrawAuditSchema, ctx.request)
                    const data = await rpc.agentWithdrawAudit(requireTenant(ctx.scope), {
                        ...input,
                        auditBy: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, MarketingEndpoint.AGENT_WITHDRAW_AUDIT)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.collections,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.COLLECTIONS, async () => {
                    const input = parseBody(collectionUpsertSchema, ctx.request)
                    const data = await rpc.collectionActivityUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MarketingEndpoint.COLLECTIONS)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.collectionParticipants,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.COLLECTION_PARTICIPANTS, async () => {
                    const input = parseBody(participantSchema, ctx.request)
                    const data = await rpc.collectionParticipantApply(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MarketingEndpoint.COLLECTION_PARTICIPANTS)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.quotesUpsert,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.QUOTES_UPSERT, async () => {
                    const input = parseBody(quoteUpsertSchema, ctx.request)
                    const data = await rpc.customerQuoteUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, MarketingEndpoint.QUOTES_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.agentLevelsList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.AGENT_LEVELS_LIST, async () => {
                    const data = await rpc.agentLevelList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, MarketingEndpoint.AGENT_LEVELS_LIST)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.agentsList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.AGENTS_LIST, async () => {
                    const data = await rpc.agentList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, MarketingEndpoint.AGENTS_LIST)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.agentWithdrawList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.AGENT_WITHDRAW_LIST, async () => {
                    const data = await rpc.agentWithdrawList(requireTenant(ctx.scope), {})
                    return okResult(ctx.scope, data, MarketingEndpoint.AGENT_WITHDRAW_LIST)
                }),
        },
        {
            method: 'POST',
            path: MARKETING_PATHS.collectionsList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<MarketingPayload>> =>
                handleRoute(ctx.scope, MarketingEndpoint.COLLECTIONS_LIST, async () => {
                    const data = await rpc.collectionActivityList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, MarketingEndpoint.COLLECTIONS_LIST)
                }),
        },
    ]
}
