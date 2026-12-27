/**
 * 商城顾客态地址路由：以 scene_token 与微信登录态推导顾客身份，强制按 customer_id 归属读写地址。
 * 复用约定：复用 customerAddress* RPC 与 publicGuards，入参经 zod 校验并剥离未知字段。
 * 关键约束：不信任客户端传入的 tenant_id/customer_id；身份校验失败返回明确 401/503，不回显数据库错误。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { SceneCustomerError, type SceneCustomerVerifier } from '@packages/fn'
import { handleRoute, PRODUCT_PATHS, publicGuards, type ProductRoute } from './shared'
import type { ProductRpc } from '../lib/rpc'
import { okResult, ProductRequestError, type ProductPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const authSchema = z.object({
    sceneToken: z.string().regex(/^[a-f0-9]{64}$/u, '场景令牌格式不合法'),
    wxLoginCode: z.string().trim().min(1).max(128),
})
const listSchema = authSchema
const upsertSchema = authSchema.extend({
    id: z.number().int().positive().optional(),
    receiver: z.string().trim().min(1).max(64),
    phone: z.string().trim().regex(/^[0-9+\- ]{5,32}$/u, '手机号格式不合法'),
    region: z.string().trim().max(128).optional(),
    detail: z.string().trim().min(1).max(256),
    isDefault: z.boolean().optional(),
})
const deleteSchema = authSchema.extend({ id: z.number().int().positive() })
const reviewCreateSchema = authSchema.extend({
    orderId: z.number().int().positive(),
    spuId: z.number().int().positive(),
    skuId: z.number().int().positive(),
    rating: z.number().int().min(1).max(5),
    content: z.string().trim().min(1).max(1000),
})
const reviewFollowUpSchema = authSchema.extend({
    reviewId: z.number().int().positive(),
    content: z.string().trim().min(1).max(1000),
})
const stockStateSchema = z.object({ spuId: z.number().int().positive() })
const refSchema = authSchema.extend({
    refType: z.enum(['SPU', 'POST', 'SCENE']),
    refId: z.number().int().positive(),
})
const favoriteListSchema = authSchema.extend({
    refType: z.enum(['SPU', 'POST', 'SCENE']).optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})
const historyListSchema = authSchema.extend({
    limit: z.number().int().min(1).max(100).default(20),
})
const consentUpsertSchema = authSchema.extend({
    consentType: z.enum(['PRIVACY_POLICY', 'PHONE_NUMBER', 'USER_AGREEMENT', 'MARKETING']),
    version: z.string().trim().min(1).max(64),
    agreed: z.boolean(),
})

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    rawBody: string,
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new ProductRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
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
            throw new ProductRequestError(error.status, error.code, error.message)
        }
        throw error
    }
}

async function assertContentSafe(rpc: Pick<ProductRpc, 'sensitiveCheck'>, tenantId: number, text: string): Promise<string> {
    const result = await rpc.sensitiveCheck(tenantId, text)
    if (result.level === 'BLOCK') throw new ProductRequestError(400, 'CONTENT_BLOCKED', '评价内容未通过安全检测')
    return result.level
}

export function createCustomerRoutes(
    rpc: Pick<
        ProductRpc,
        | 'customerAddressList'
        | 'customerAddressUpsert'
        | 'customerAddressDelete'
        | 'customerReviewCreate'
        | 'customerReviewFollowUp'
        | 'sensitiveCheck'
        | 'memberConsentUpsert'
        | 'memberConsentList'
        | 'memberDataExport'
        | 'memberAnonymize'
        | 'stockState'
        | 'dailyLoginClaim'
        | 'favoriteToggle'
        | 'favoriteList'
        | 'viewHistoryAdd'
        | 'viewHistoryList'
    >,
    verifier: SceneCustomerVerifier,
): readonly ProductRoute[] {
    const guards = publicGuards()
    return [
        {
            method: 'POST',
            path: PRODUCT_PATHS.customerAddressList,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.address.list', async () => {
                    const input = parseBody(listSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.customerAddressList(customer.tenantId, customer.customerId)
                    return okResult(ctx.scope, data, 'public.mall.address.list')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.customerAddressUpsert,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.address.upsert', async () => {
                    const input = parseBody(upsertSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.customerAddressUpsert(customer.tenantId, {
                        id: input.id,
                        receiver: input.receiver,
                        phone: input.phone,
                        region: input.region,
                        detail: input.detail,
                        isDefault: input.isDefault,
                        customerId: customer.customerId,
                    })
                    return okResult(ctx.scope, data, 'public.mall.address.upsert')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.customerAddressDelete,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.address.delete', async () => {
                    const input = parseBody(deleteSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.customerAddressDelete(customer.tenantId, {
                        customerId: customer.customerId,
                        id: input.id,
                    })
                    return okResult(ctx.scope, data, 'public.mall.address.delete')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.customerReviewCreate,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.reviews.create', async () => {
                    const input = parseBody(reviewCreateSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const moderationLevel = await assertContentSafe(rpc, customer.tenantId, input.content)
                    const data = await rpc.customerReviewCreate(customer.tenantId, {
                        customerId: customer.customerId,
                        orderId: input.orderId,
                        spuId: input.spuId,
                        skuId: input.skuId,
                        rating: input.rating,
                        content: input.content,
                        moderationLevel,
                    })
                    return okResult(ctx.scope, data, 'public.mall.reviews.create')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.customerReviewFollowUp,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.reviews.follow-up', async () => {
                    const input = parseBody(reviewFollowUpSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const moderationLevel = await assertContentSafe(rpc, customer.tenantId, input.content)
                    const data = await rpc.customerReviewFollowUp(customer.tenantId, {
                        customerId: customer.customerId,
                        reviewId: input.reviewId,
                        content: input.content,
                        moderationLevel,
                    })
                    return okResult(ctx.scope, data, 'public.mall.reviews.follow-up')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.customerConsentUpsert,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.consent.upsert', async () => {
                    const input = parseBody(consentUpsertSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.memberConsentUpsert(customer.tenantId, {
                        customerId: customer.customerId,
                        consentType: input.consentType,
                        version: input.version,
                        agreed: input.agreed,
                    })
                    return okResult(ctx.scope, data, 'public.mall.consent.upsert')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.customerConsentList,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.consent.list', async () => {
                    const input = parseBody(authSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const items = await rpc.memberConsentList(customer.tenantId, customer.customerId)
                    return okResult(ctx.scope, { items }, 'public.mall.consent.list')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.customerDataExport,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.data.export', async () => {
                    const input = parseBody(authSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.memberDataExport(customer.tenantId, customer.customerId)
                    if (data === null) throw new ProductRequestError(404, 'NOT_FOUND', '顾客不存在')
                    return okResult(ctx.scope, data, 'public.mall.data.export')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.customerAnonymize,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.account.anonymize', async () => {
                    const input = parseBody(authSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.memberAnonymize(customer.tenantId, customer.customerId)
                    return okResult(ctx.scope, data, 'public.mall.account.anonymize')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.customerStockState,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.stock-state', async () => {
                    const input = parseBody(stockStateSchema, ctx.request.rawBody)
                    const data = await rpc.stockState(requireTenant(ctx.scope), input.spuId)
                    if (data === null) throw new ProductRequestError(404, 'NOT_FOUND', '商品不存在')
                    return okResult(ctx.scope, data, 'public.mall.stock-state')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.dailyLoginClaim,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.daily-login.claim', async () => {
                    const input = parseBody(authSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.dailyLoginClaim(customer.tenantId, customer.customerId)
                    return okResult(ctx.scope, data, 'public.mall.daily-login.claim')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.favoriteToggle,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.favorite.toggle', async () => {
                    const input = parseBody(refSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.favoriteToggle(customer.tenantId, {
                        customerId: customer.customerId,
                        refType: input.refType,
                        refId: input.refId,
                    })
                    return okResult(ctx.scope, data, 'public.mall.favorite.toggle')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.favoriteList,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.favorite.list', async () => {
                    const input = parseBody(favoriteListSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.favoriteList(customer.tenantId, {
                        customerId: customer.customerId,
                        ...(input.refType ? { refType: input.refType } : {}),
                        page: input.page,
                        pageSize: input.pageSize,
                    })
                    return okResult(ctx.scope, data, 'public.mall.favorite.list')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.viewHistoryAdd,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.view-history.add', async () => {
                    const input = parseBody(refSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.viewHistoryAdd(customer.tenantId, {
                        customerId: customer.customerId,
                        refType: input.refType,
                        refId: input.refId,
                    })
                    return okResult(ctx.scope, data, 'public.mall.view-history.add')
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.viewHistoryList,
            guards,
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, 'public.mall.view-history.list', async () => {
                    const input = parseBody(historyListSchema, ctx.request.rawBody)
                    const customer = await requireCustomer(verifier, requireTenant(ctx.scope), input)
                    const data = await rpc.viewHistoryList(customer.tenantId, {
                        customerId: customer.customerId,
                        limit: input.limit,
                    })
                    return okResult(ctx.scope, data, 'public.mall.view-history.list')
                }),
        },
    ]
}
