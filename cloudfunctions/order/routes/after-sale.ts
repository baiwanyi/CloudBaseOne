/**
 * 商城售后路由：审核队列、售后申请与双人分离审核。
 * 复用约定：入参经 zod 校验，数据经 RPC 端口；读用 order:read、写用 order:update，申请人与审批人取会话身份。
 * 关键约束：审核通过时服务端调用原路退款并幂等回退会员账本，同一账号不得同时申请与审批。
 */
import { afterSaleAuditSchema, afterSaleListSchema, afterSaleSubmitSchema, parseBody } from './fields'
import { handleRoute, ORDER_PATHS, readGuards, writeGuards, type OrderRoute } from './shared'
import type { OrderRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { OrderEndpoint } from '../../../modules/order/order.contracts'
import { okResult, type OrderPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createAfterSaleRoutes(rpc: OrderRpc): readonly OrderRoute[] {
    return [
        {
            method: 'POST',
            path: ORDER_PATHS.afterSaleList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.AFTER_SALE_LIST, async () => {
                    const input = parseBody(afterSaleListSchema, ctx.request)
                    const data = await rpc.afterSaleList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, OrderEndpoint.AFTER_SALE_LIST)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.afterSaleSubmit,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.AFTER_SALE_SUBMIT, async () => {
                    const input = parseBody(afterSaleSubmitSchema, ctx.request)
                    const data = await rpc.afterSaleSubmit(requireTenant(ctx.scope), {
                        ...input,
                        submitBy: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, OrderEndpoint.AFTER_SALE_SUBMIT)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.afterSaleAudit,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.AFTER_SALE_AUDIT, async () => {
                    const input = parseBody(afterSaleAuditSchema, ctx.request)
                    const data = await rpc.afterSaleAudit(requireTenant(ctx.scope), {
                        ...input,
                        auditBy: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, OrderEndpoint.AFTER_SALE_AUDIT)
                }),
        },
    ]
}
