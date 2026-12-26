/**
 * 库存写入路由：入库与盘点调整。
 * 复用约定：入参经 zod 校验，操作人取会话 uid，统一使用 stock:update 写守卫。
 * 关键约束：入库成本与盘点差异由数据库函数在事务内计算并写流水；租户由固定单租户回填。
 */
import { parseBody, stockAdjustSchema, stockInboundSchema } from './fields'
import { handleRoute, INVENTORY_PATHS, writeGuards, type InventoryRoute } from './shared'
import type { InventoryRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { InventoryEndpoint } from '../../../modules/inventory/inventory.contracts'
import { okResult, type InventoryPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createWriteRoutes(rpc: InventoryRpc): readonly InventoryRoute[] {
    return [
        {
            method: 'POST',
            path: INVENTORY_PATHS.stockInbound,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.STOCK_INBOUND, async () => {
                    const input = parseBody(stockInboundSchema, ctx.request)
                    const data = await rpc.stockInbound(requireTenant(ctx.scope), input, ctx.scope.uid ?? 'system')
                    return okResult(ctx.scope, data, InventoryEndpoint.STOCK_INBOUND)
                }),
        },
        {
            method: 'POST',
            path: INVENTORY_PATHS.stockAdjust,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.STOCK_ADJUST, async () => {
                    const input = parseBody(stockAdjustSchema, ctx.request)
                    const data = await rpc.stockAdjust(requireTenant(ctx.scope), input, ctx.scope.uid ?? 'system')
                    return okResult(ctx.scope, data, InventoryEndpoint.STOCK_ADJUST)
                }),
        },
    ]
}
