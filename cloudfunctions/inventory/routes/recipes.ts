/**
 * 配方与预估路由：成品配方读取、保存新版本与停用。
 * 复用约定：入参经 zod 校验，读用 stock:read、写用 stock:update；保存后旧版本停用并保留历史。
 * 关键约束：仅成品可维护配方且物料不可重复；租户由固定单租户回填。
 */
import { parseBody, recipeDeleteSchema, recipeGetSchema, recipeUpsertSchema } from './fields'
import { handleRoute, INVENTORY_PATHS, readGuards, writeGuards, type InventoryRoute } from './shared'
import type { InventoryRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { InventoryEndpoint } from '../../../modules/inventory/inventory.contracts'
import { okResult, type InventoryPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createRecipeRoutes(rpc: InventoryRpc): readonly InventoryRoute[] {
    return [
        {
            method: 'POST',
            path: INVENTORY_PATHS.recipeGet,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.RECIPE_GET, async () => {
                    const { productSkuId } = parseBody(recipeGetSchema, ctx.request)
                    const detail = await rpc.recipeGet(requireTenant(ctx.scope), productSkuId)
                    return okResult(ctx.scope, { item: detail }, InventoryEndpoint.RECIPE_GET)
                }),
        },
        {
            method: 'POST',
            path: INVENTORY_PATHS.recipeUpsert,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.RECIPE_UPSERT, async () => {
                    const input = parseBody(recipeUpsertSchema, ctx.request)
                    const data = await rpc.recipeUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, InventoryEndpoint.RECIPE_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: INVENTORY_PATHS.recipeDelete,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<InventoryPayload>> =>
                handleRoute(ctx.scope, InventoryEndpoint.RECIPE_DELETE, async () => {
                    const { productSkuId } = parseBody(recipeDeleteSchema, ctx.request)
                    const data = await rpc.recipeDelete(requireTenant(ctx.scope), productSkuId)
                    return okResult(ctx.scope, data, InventoryEndpoint.RECIPE_DELETE)
                }),
        },
    ]
}
