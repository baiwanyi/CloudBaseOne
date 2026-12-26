/**
 * 路由公共构造：库存函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：管理读端点用 stock:read、写端点用 stock:update；租户由固定单租户回填。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { InventoryPermission } from '../../../modules/inventory/inventory.contracts'
import { normalizeRouteError, type InventoryPayload } from '../lib/response'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type InventoryScope,
} from '../middleware'

export type InventoryRoute = RouteDefinition<InventoryScope, InventoryPayload>

export function readGuards(): readonly HttpGuard<InventoryScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createSessionGuard(InventoryPermission.READ),
        createTenantGuard(),
    ]
}

export function writeGuards(): readonly HttpGuard<InventoryScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('write'),
        createSessionGuard(InventoryPermission.UPDATE),
        createTenantGuard(),
    ]
}

export function handleRoute(
    scope: InventoryScope,
    action: string,
    run: () => Promise<DispatchResult<InventoryPayload>>,
): Promise<DispatchResult<InventoryPayload>> {
    scope.action = action
    return run()
}

export const inventoryNormalizer = createEnvelopeNormalizer<InventoryPayload, InventoryScope>({
    mapError: (error, scope): NormalizedFailure<InventoryPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<InventoryPayload> => normalizeRouteError(error, scope),
})

/** 函数内路由路径：与 pathPrefix=/inventory 拼接后对应契约端点 */
export const INVENTORY_PATHS = {
    storeList: '/stores/list',
    stockList: '/stock/list',
    stockGet: '/stock/get',
    stockInbound: '/stock/inbound',
    stockAdjust: '/stock/adjust',
    stockLogs: '/stock/logs',
    stockAlerts: '/stock/alerts',
    stockEstimate: '/stock/estimate',
    stockSkus: '/stock/skus',
    recipeGet: '/recipes/get',
    recipeUpsert: '/recipes/upsert',
    recipeDelete: '/recipes/delete',
} as const
