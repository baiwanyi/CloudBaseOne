/**
 * 订单域公开路由：脱敏订单状态查询与商城 6.2 结算/下单。
 * 复用约定：免会话，仅 publicGuards 限流与租户解析；租户与门店由 MALL 场景码在服务端解析，不信任请求体。
 * 关键约束：商城金额、库存与运费一律服务端重算；下单沿用订单号幂等与积分预留链路。
 */
import { z } from 'zod'
import { mallCheckoutSchema, mallOrderCreateSchema, parseBody } from './fields'
import { handleRoute, ORDER_PATHS, publicGuards, type OrderRoute } from './shared'
import type { CreditClient } from '../lib/credit-client'
import type { OrderRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import {
    OrderPublicEndpoint,
    type MallAddressSnapshot,
    type MallSceneResolveResult,
} from '../../../modules/order/order.contracts'
import { createOrderWithCredit } from '../lib/order-credit'
import { okResult, OrderRequestError, type OrderPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const orderNoSchema = z.object({ orderNo: z.string().trim().min(1).max(64) })

interface ResolvedMallScene {
    readonly tenantId: number
    readonly storeId: number
}

/** 由 MALL 场景码解析租户与门店，停用、过期或非商城类型统一拒绝 */
async function resolveMallScene(rpc: OrderRpc, code: string): Promise<ResolvedMallScene> {
    const resolved: MallSceneResolveResult | null = await rpc.sceneCodeResolve(code)
    if (
        resolved === null ||
        resolved.codeType !== 'MALL' ||
        !Number.isSafeInteger(resolved.tenantId) ||
        resolved.tenantId <= 0 ||
        resolved.bizId === null ||
        !Number.isSafeInteger(resolved.bizId) ||
        resolved.bizId <= 0
    ) {
        throw new OrderRequestError(404, 'SCENE_INVALID', '商城场景码无效')
    }
    return { tenantId: resolved.tenantId, storeId: resolved.bizId }
}

export function createPublicRoutes(rpc: OrderRpc, credit: CreditClient | null = null): readonly OrderRoute[] {
    return [
        {
            method: 'POST',
            path: ORDER_PATHS.publicStatus,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderPublicEndpoint.STATUS, async () => {
                    const input = parseBody(orderNoSchema, ctx.request)
                    const item = await rpc.publicStatus(requireTenant(ctx.scope), input.orderNo)
                    if (item === null) throw new OrderRequestError(404, 'NOT_FOUND', '订单不存在')
                    return okResult(ctx.scope, { item }, OrderPublicEndpoint.STATUS)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.publicMallCheckout,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderPublicEndpoint.MALL_CHECKOUT, async () => {
                    const input = parseBody(mallCheckoutSchema, ctx.request)
                    const scene = await resolveMallScene(rpc, input.sceneCode)
                    const result = await rpc.mallCheckoutPreview(scene.tenantId, {
                        customerId: input.customerId,
                        storeId: scene.storeId,
                        ...(input.addressId === undefined ? {} : { addressId: input.addressId }),
                        ...(input.address === undefined ? {} : { address: input.address }),
                        items: input.items,
                    })
                    return okResult(ctx.scope, result, OrderPublicEndpoint.MALL_CHECKOUT)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.publicMallOrderCreate,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderPublicEndpoint.MALL_ORDER_CREATE, async () => {
                    const input = parseBody(mallOrderCreateSchema, ctx.request)
                    const scene = await resolveMallScene(rpc, input.sceneCode)
                    const preview = await rpc.mallCheckoutPreview(scene.tenantId, {
                        customerId: input.customerId,
                        storeId: scene.storeId,
                        ...(input.addressId === undefined ? {} : { addressId: input.addressId }),
                        ...(input.address === undefined ? {} : { address: input.address }),
                        items: input.items,
                    })
                    const snapshot: MallAddressSnapshot = preview.addressSnapshot
                    const data = await createOrderWithCredit(rpc, credit, scene.tenantId, {
                        orderNo: input.orderNo,
                        storeId: scene.storeId,
                        customerId: input.customerId,
                        channel: 'MALL',
                        fulfillmentType: 'express',
                        addressSnapshot: snapshot,
                        items: input.items,
                        receiverName: snapshot.receiver,
                        receiverPhone: snapshot.phone,
                        receiverAddr:
                            snapshot.region.length > 0 ? `${snapshot.region} ${snapshot.detail}` : snapshot.detail,
                        ...(input.remark === undefined ? {} : { remark: input.remark }),
                    })
                    return okResult(ctx.scope, data, OrderPublicEndpoint.MALL_ORDER_CREATE)
                }),
        },
    ]
}
