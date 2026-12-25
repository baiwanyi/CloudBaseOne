/**
 * 订单域公开只读路由：按订单号返回脱敏订单状态供小程序展示。
 * 复用约定：免会话，仅 publicGuards 限流与租户解析；收货信息与内部归因由 RPC 白名单排除。
 * 关键约束：不提供公开下单或状态变更接口，资金与履约写操作须经有鉴权链路。
 */
import { z } from 'zod'
import { parseBody } from './fields'
import { handleRoute, ORDER_PATHS, publicGuards, type OrderRoute } from './shared'
import type { OrderRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { OrderPublicEndpoint } from '../../../modules/order/order.contracts'
import { okResult, OrderRequestError, type OrderPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const orderNoSchema = z.object({ orderNo: z.string().trim().min(1).max(64) })

export function createPublicRoutes(rpc: OrderRpc): readonly OrderRoute[] {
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
    ]
}
