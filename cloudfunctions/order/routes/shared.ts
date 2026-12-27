/**
 * 路由公共构造：订单履约函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：全部端点需会话鉴权，读用 ORDER_READ、写用 ORDER_UPDATE；租户由固定单租户回填。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import { createTerminalOrSessionGuard, readEnvString } from '@packages/fn'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { OrderPermission } from '../../../modules/order/order.contracts'
import { normalizeRouteError, type OrderPayload } from '../lib/response'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type OrderScope,
} from '../middleware'

export type OrderRoute = RouteDefinition<OrderScope, OrderPayload>

/** 读取类守卫组合：来源 → JSON → 限流 → 会话 ORDER_READ → 租户 */
/** 公开只读守卫：限流与固定单租户，不校验会话与权限码；数据过滤由公开 RPC 强制 */
export function publicGuards(): readonly HttpGuard<OrderScope>[] {
    return [createRateGuard('public'), createTenantGuard()]
}

export function readGuards(): readonly HttpGuard<OrderScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createTerminalOrSessionGuard(
            readEnvString('TERMINAL_SESSION_KEY'),
            OrderPermission.READ,
            createSessionGuard(OrderPermission.READ),
        ),
        createTenantGuard(),
    ]
}

/** 写入类守卫组合：来源 → JSON → 限流 → 会话 ORDER_UPDATE → 租户 */
export function writeGuards(): readonly HttpGuard<OrderScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('write'),
        createTerminalOrSessionGuard(
            readEnvString('TERMINAL_SESSION_KEY'),
            OrderPermission.UPDATE,
            createSessionGuard(OrderPermission.UPDATE),
        ),
        createTenantGuard(),
    ]
}

export function handleRoute(
    scope: OrderScope,
    action: string,
    run: () => Promise<DispatchResult<OrderPayload>>,
): Promise<DispatchResult<OrderPayload>> {
    scope.action = action
    return run()
}

export const orderNormalizer = createEnvelopeNormalizer<OrderPayload, OrderScope>({
    mapError: (error, scope): NormalizedFailure<OrderPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<OrderPayload> => normalizeRouteError(error, scope),
})

/** 函数内路由路径：与 pathPrefix=/order 拼接后对应契约端点 */
export const ORDER_PATHS = {
    ordersList: '/orders/list',
    ordersGet: '/orders/get',
    ordersCreate: '/orders/create',
    ordersTransition: '/orders/transition',
    ordersShip: '/orders/ship',
    ordersExport: '/orders/export',
    afterSaleList: '/after-sale/list',
    afterSaleSubmit: '/after-sale/submit',
    afterSaleAudit: '/after-sale/audit',
    posPolicyList: '/pos/policy/list',
    posPolicyUpsert: '/pos/policy/upsert',
    posCheckoutPreview: '/pos/checkout/preview',
    posAuthorizationRequest: '/pos/authorization/request',
    posAuthorizationDecide: '/pos/authorization/decide',
    tablesList: '/tables/list',
    tablesUpsert: '/tables/upsert',
    tablesOpen: '/tables/open',
    tablesAddItems: '/tables/add-items',
    tablesMerge: '/tables/merge',
    tablesClear: '/tables/clear',
    tablesReservation: '/tables/reservation',
    publicStatus: '/public/status',
    publicMallCheckout: '/public/mall/checkout',
    publicMallOrderCreate: '/public/mall/order/create',
    customerOrders: '/public/mall/orders',
    customerAfterSaleList: '/public/mall/after-sale/list',
    customerAfterSaleSubmit: '/public/mall/after-sale/submit',
} as const
