/**
 * 订单履约路由：订单创建、详情、列表与状态机流转。
 * 复用约定：入参经 zod 校验，数据经 RPC 端口，读用 order:read、写用 order:update。
 * 关键约束：创建与状态流转在数据库事务内联动商品库存、场景价与代理商佣金。
 */
import { CreditInsufficientError, runWithExportCredit, type CreditClient } from '@packages/fn'
import { idOnlySchema, orderCreateSchema, orderExportSchema, orderListSchema, orderTransitionSchema, parseBody } from './fields'
import { handleRoute, ORDER_PATHS, readGuards, writeGuards, type OrderRoute } from './shared'
import type { OrderRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { OrderEndpoint } from '../../../modules/order/order.contracts'
import { createOrderWithCredit } from '../lib/order-credit'
import { okResult, OrderRequestError, type OrderPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createOrderRoutes(rpc: OrderRpc, credit: CreditClient | null = null): readonly OrderRoute[] {
    return [
        {
            method: 'POST',
            path: ORDER_PATHS.ordersList,
            guards: readGuards(),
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
            guards: readGuards(),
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
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.ORDERS_CREATE, async () => {
                    const input = parseBody(orderCreateSchema, ctx.request)
                    const data = await createOrderWithCredit(rpc, credit, requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, OrderEndpoint.ORDERS_CREATE)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.ordersTransition,
            guards: writeGuards(),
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
        {
            method: 'POST',
            path: ORDER_PATHS.ordersShip,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.ORDERS_SHIP, async () => {
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.orderShip(requireTenant(ctx.scope), id)
                    return okResult(ctx.scope, data, OrderEndpoint.ORDERS_SHIP)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.ordersExport,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.ORDERS_EXPORT, async () => {
                    const input = parseBody(orderExportSchema, ctx.request)
                    const operator = ctx.scope.uid ?? 'unknown'
                    try {
                        const data = await runWithExportCredit(
                            {
                                credit,
                                eventType: 'export',
                                operator,
                                fingerprint: JSON.stringify(input),
                                action: OrderEndpoint.ORDERS_EXPORT,
                            },
                            () => rpc.orderExport(requireTenant(ctx.scope), input, operator),
                        )
                        return okResult(ctx.scope, data, OrderEndpoint.ORDERS_EXPORT)
                    } catch (error) {
                        if (error instanceof CreditInsufficientError) {
                            throw new OrderRequestError(422, 'INSUFFICIENT_CREDIT', '积分不足，无法导出订单')
                        }
                        throw error
                    }
                }),
        },
    ]
}
