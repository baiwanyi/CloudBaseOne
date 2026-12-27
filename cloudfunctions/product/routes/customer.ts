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

export function createCustomerRoutes(
    rpc: Pick<ProductRpc, 'customerAddressList' | 'customerAddressUpsert' | 'customerAddressDelete'>,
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
    ]
}
