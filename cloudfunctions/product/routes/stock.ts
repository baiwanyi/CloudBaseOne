/**
 * 商品域管理路由（三）：库存查询、流水、入库、调整、扣减与回滚。
 * 复用约定：入参经 zod 校验，幂等与并发控制由数据库函数在事务内完成。
 * 关键约束：扣减与回滚要求 refId；库存不足与格式错误由 RPC 写结果转换为 400。
 */
import {
    parseBody,
    stockAdjustSchema,
    stockDeductSchema,
    stockInSchema,
    stockLogsSchema,
    stockLookupSchema,
    stockRollbackSchema,
} from './fields'
import { handleRoute, PRODUCT_PATHS, readGuards, writeGuards, type ProductRoute } from './shared'
import type { ProductRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ProductEndpoint } from '../../../modules/product/product.contracts'
import { okResult, ProductRequestError, type ProductPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createStockRoutes(rpc: ProductRpc, store: SessionAuthStore): readonly ProductRoute[] {
    return [
        {
            method: 'POST',
            path: PRODUCT_PATHS.stockLookup,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.STOCK_LOOKUP, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(stockLookupSchema, ctx.request)
                    const result = await rpc.stockLookup(tenantId, input.skuId ?? null, input.code ?? '')
                    if (result === null) throw new ProductRequestError(404, 'NOT_FOUND', '未找到匹配的库存记录')
                    return okResult(ctx.scope, result, ProductEndpoint.STOCK_LOOKUP)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.stockLogs,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.STOCK_LOGS, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(stockLogsSchema, ctx.request)
                    const result = await rpc.stockLogs(tenantId, input.skuId ?? null, input.page, input.pageSize)
                    return okResult(
                        ctx.scope,
                        {
                            ...result,
                            page: input.page,
                            pageSize: input.pageSize,
                        },
                        ProductEndpoint.STOCK_LOGS,
                    )
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.stockIn,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.STOCK_IN, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const operator = ctx.scope.uid ?? 'system'
                    const input = parseBody(stockInSchema, ctx.request)
                    const data = await rpc.stockIn(tenantId, input, operator)
                    return okResult(ctx.scope, data, ProductEndpoint.STOCK_IN)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.stockAdjust,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.STOCK_ADJUST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const operator = ctx.scope.uid ?? 'system'
                    const input = parseBody(stockAdjustSchema, ctx.request)
                    const data = await rpc.stockAdjust(tenantId, input, operator)
                    return okResult(ctx.scope, data, ProductEndpoint.STOCK_ADJUST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.stockDeduct,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.STOCK_DEDUCT, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const operator = ctx.scope.uid ?? 'system'
                    const input = parseBody(stockDeductSchema, ctx.request)
                    const data = await rpc.stockDeduct(tenantId, input.skuId, input.quantity, input.refId, operator)
                    return okResult(ctx.scope, data, ProductEndpoint.STOCK_DEDUCT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.stockRollback,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.STOCK_ROLLBACK, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(stockRollbackSchema, ctx.request)
                    const data = await rpc.stockRollback(tenantId, input.refId)
                    return okResult(ctx.scope, data, ProductEndpoint.STOCK_ROLLBACK)
                }),
        },
    ]
}
