/**
 * 收银台路由：折扣权限配置、被扫/主扫应付试算与超限二次授权。
 * 复用约定：入参经 zod 校验，数据经 OrderRpc；读用 order:read、写用 order:update。
 * 关键约束：应付金额与折扣权限由服务端重算，超限返回 403 AUTHORIZATION_REQUIRED；申请与授权身份取会话 uid。
 */
import {
    parseBody,
    posAuthorizationDecideSchema,
    posAuthorizationRequestSchema,
    posCheckoutPreviewSchema,
    posPolicyUpsertSchema,
} from './fields'
import { handleRoute, ORDER_PATHS, readGuards, writeGuards, type OrderRoute } from './shared'
import type { OrderRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { OrderEndpoint } from '../../../modules/order/order.contracts'
import { okResult, type OrderPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createPosRoutes(rpc: OrderRpc): readonly OrderRoute[] {
    return [
        {
            method: 'POST',
            path: ORDER_PATHS.posPolicyList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.POS_POLICY_LIST, async () => {
                    const data = await rpc.posPolicyList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, OrderEndpoint.POS_POLICY_LIST)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.posPolicyUpsert,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.POS_POLICY_UPSERT, async () => {
                    const input = parseBody(posPolicyUpsertSchema, ctx.request)
                    const data = await rpc.posPolicyUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, OrderEndpoint.POS_POLICY_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.posCheckoutPreview,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.POS_CHECKOUT_PREVIEW, async () => {
                    const input = parseBody(posCheckoutPreviewSchema, ctx.request)
                    const data = await rpc.posCheckoutPreview(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, OrderEndpoint.POS_CHECKOUT_PREVIEW)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.posAuthorizationRequest,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.POS_AUTHORIZATION_REQUEST, async () => {
                    const input = parseBody(posAuthorizationRequestSchema, ctx.request)
                    const data = await rpc.posAuthorizationRequest(requireTenant(ctx.scope), {
                        ...input,
                        requestedBy: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, OrderEndpoint.POS_AUTHORIZATION_REQUEST)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.posAuthorizationDecide,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.POS_AUTHORIZATION_DECIDE, async () => {
                    const input = parseBody(posAuthorizationDecideSchema, ctx.request)
                    const data = await rpc.posAuthorizationDecide(requireTenant(ctx.scope), {
                        ...input,
                        authorizedBy: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, OrderEndpoint.POS_AUTHORIZATION_DECIDE)
                }),
        },
    ]
}
