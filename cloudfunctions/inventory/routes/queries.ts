/**
 * 库存查询路由：门店列表、库存列表/详情、流水、预警、SKU 选项与预估可售。
 * 复用约定：入参经 zod 校验，数据经 RPC 端口，统一使用 stock:read 读守卫。
 * 关键约束：租户由固定单租户回填；不存在库存记录返回 404，配方缺失由 RPC 业务错误归一。
 */
import { parseBody, skuOptionsSchema, stockAlertsSchema, stockEstimateSchema, stockGetSchema, stockListSchema, stockLogsSchema } from './fields'
import { handleRoute, INVENTORY_PATHS, readGuards, type InventoryRoute } from './shared'
import type { InventoryRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { InventoryEndpoint } from '../../../modules/inventory/inventory.contracts'
import { InventoryRequestError, okResult, type InventoryPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createQueryRoutes(rpc: InventoryRpc): readonly InventoryRoute[] {
    return [
        {
            method: 'POST',
            path: INVENTORY_PATHS.storeList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.STORE_LIST, async () => {
                    const data = await rpc.storeList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, InventoryEndpoint.STORE_LIST)
                }),
        },
        {
            method: 'POST',
            path: INVENTORY_PATHS.stockList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.STOCK_LIST, async () => {
                    const input = parseBody(stockListSchema, ctx.request)
                    const data = await rpc.stockList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, InventoryEndpoint.STOCK_LIST)
                }),
        },
        {
            method: 'POST',
            path: INVENTORY_PATHS.stockGet,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.STOCK_GET, async () => {
                    const input = parseBody(stockGetSchema, ctx.request)
                    const item = await rpc.stockGet(requireTenant(ctx.scope), input.skuId, input.storeId)
                    if (item === null) throw new InventoryRequestError(404, 'NOT_FOUND', '库存记录不存在')
                    return okResult(ctx.scope, { item }, InventoryEndpoint.STOCK_GET)
                }),
        },
        {
            method: 'POST',
            path: INVENTORY_PATHS.stockLogs,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.STOCK_LOGS, async () => {
                    const input = parseBody(stockLogsSchema, ctx.request)
                    const data = await rpc.stockLogs(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, InventoryEndpoint.STOCK_LOGS)
                }),
        },
        {
            method: 'POST',
            path: INVENTORY_PATHS.stockAlerts,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.STOCK_ALERTS, async () => {
                    const input = parseBody(stockAlertsSchema, ctx.request)
                    const data = await rpc.stockAlerts(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, InventoryEndpoint.STOCK_ALERTS)
                }),
        },
        {
            method: 'POST',
            path: INVENTORY_PATHS.stockSkus,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.STOCK_SKUS, async () => {
                    const input = parseBody(skuOptionsSchema, ctx.request)
                    const data = await rpc.skuOptions(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, InventoryEndpoint.STOCK_SKUS)
                }),
        },
        {
            method: 'POST',
            path: INVENTORY_PATHS.stockEstimate,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.STOCK_ESTIMATE, async () => {
                    const input = parseBody(stockEstimateSchema, ctx.request)
                    const data = await rpc.stockEstimate(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, InventoryEndpoint.STOCK_ESTIMATE)
                }),
        },
    ]
}
