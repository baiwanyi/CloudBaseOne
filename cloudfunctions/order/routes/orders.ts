/**
 * 订单履约路由：订单创建、详情、列表与状态机流转。
 * 复用约定：入参经 zod 校验，数据经 RPC 端口，读用 order:read、写用 order:update。
 * 关键约束：创建与状态流转在数据库事务内联动商品库存、场景价与代理商佣金。
 */
import { idOnlySchema, orderCreateSchema, orderListSchema, orderTransitionSchema, parseBody } from './fields'
import { handleRoute, ORDER_PATHS, readGuards, writeGuards, type OrderRoute } from './shared'
import type { OrderRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { OrderEndpoint } from '../../../modules/order/order.contracts'
import { okResult, OrderRequestError, type OrderPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createOrderRoutes(rpc: OrderRpc, store: SessionAuthStore): readonly OrderRoute[] {
    return [
        {
            method: 'POST',
            path: ORDER_PATHS.ordersList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.ORDERS_LIST, async () => {
                    const input = parseBody(orderListSchema, ctx.request)
                    const result = await rpc.orderList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, result, OrderEndpoint.ORDERS_LIST)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.ordersGet,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.ORDERS_GET, async () => {
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const item = await rpc.orderGet(requireTenant(ctx.scope), id)
                    if (item === null) throw new OrderRequestError(404, 'NOT_FOUND', '订单不存在')
                    return okResult(ctx.scope, { item }, OrderEndpoint.ORDERS_GET)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.ordersCreate,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.ORDERS_CREATE, async () => {
                    const input = parseBody(orderCreateSchema, ctx.request)
                    const data = await rpc.orderCreate(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, OrderEndpoint.ORDERS_CREATE)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.ordersTransition,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.ORDERS_TRANSITION, async () => {
                    const input = parseBody(orderTransitionSchema, ctx.request)
                    const data = await rpc.orderTransition(
                        requireTenant(ctx.scope),
                        input.id,
                        input.status,
                        input.remark ?? null,
                    )
                    return okResult(ctx.scope, data, OrderEndpoint.ORDERS_TRANSITION)
                }),
        },
    ]
}
