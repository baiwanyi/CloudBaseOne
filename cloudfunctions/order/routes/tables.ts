/**
 * 桌台点单路由：桌台维护、开台、加菜、合单、清台与预约。
 * 复用约定：入参经 zod 校验，数据经 OrderRpc；读用 order:read、写用 order:update。
 * 关键约束：桌台订单复用 orders(channel='POS') 七态与支付底座，价格与库存由服务端重算。
 */
import {
    parseBody,
    tableAddItemsSchema,
    tableIdSchema,
    tableListSchema,
    tableMergeSchema,
    tableOpenSchema,
    tableReservationSchema,
    tableUpsertSchema,
} from './fields'
import { handleRoute, ORDER_PATHS, readGuards, writeGuards, type OrderRoute } from './shared'
import type { OrderRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { OrderEndpoint } from '../../../modules/order/order.contracts'
import { okResult, type OrderPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createTableRoutes(rpc: OrderRpc): readonly OrderRoute[] {
    return [
        {
            method: 'POST',
            path: ORDER_PATHS.tablesList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.TABLES_LIST, async () => {
                    const { storeId } = parseBody(tableListSchema, ctx.request)
                    const data = await rpc.tableList(requireTenant(ctx.scope), storeId ?? null)
                    return okResult(ctx.scope, data, OrderEndpoint.TABLES_LIST)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.tablesUpsert,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.TABLES_UPSERT, async () => {
                    const input = parseBody(tableUpsertSchema, ctx.request)
                    const data = await rpc.tableUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, OrderEndpoint.TABLES_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.tablesOpen,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.TABLES_OPEN, async () => {
                    const input = parseBody(tableOpenSchema, ctx.request)
                    const data = await rpc.tableOpen(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, OrderEndpoint.TABLES_OPEN)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.tablesAddItems,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.TABLES_ADD_ITEMS, async () => {
                    const input = parseBody(tableAddItemsSchema, ctx.request)
                    const data = await rpc.tableAddItems(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, OrderEndpoint.TABLES_ADD_ITEMS)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.tablesMerge,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.TABLES_MERGE, async () => {
                    const input = parseBody(tableMergeSchema, ctx.request)
                    const data = await rpc.tableMerge(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, OrderEndpoint.TABLES_MERGE)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.tablesClear,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.TABLES_CLEAR, async () => {
                    const { tableId } = parseBody(tableIdSchema, ctx.request)
                    const data = await rpc.tableClear(requireTenant(ctx.scope), tableId)
                    return okResult(ctx.scope, data, OrderEndpoint.TABLES_CLEAR)
                }),
        },
        {
            method: 'POST',
            path: ORDER_PATHS.tablesReservation,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<OrderPayload>> =>
                handleRoute(ctx.scope, OrderEndpoint.TABLES_RESERVATION, async () => {
                    const input = parseBody(tableReservationSchema, ctx.request)
                    const data = await rpc.tableReservation(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, OrderEndpoint.TABLES_RESERVATION)
                }),
        },
    ]
}
