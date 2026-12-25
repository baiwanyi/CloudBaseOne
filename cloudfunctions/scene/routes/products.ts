/**
 * 场景商品定价路由：场景价、推荐位与独立库存的读取与维护。
 * 复用约定：入参经 zod 校验，数据经 RPC 端口，读用 scene:read、写用 scene:update。
 * 关键约束：业务冲突与不存在由 RPC 写结果归一为业务错误。
 */
import { idOnlySchema, parseBody, sceneProductListSchema, sceneProductUpsertSchema } from './fields'
import { handleRoute, readGuards, SCENE_PATHS, writeGuards, type SceneRoute } from './shared'
import type { SceneRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { SceneEndpoint } from '../../../modules/scene/scene.contracts'
import { okResult, type ScenePayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createSceneProductRoutes(rpc: SceneRpc, store: SessionAuthStore): readonly SceneRoute[] {
    return [
        {
            method: 'POST',
            path: SCENE_PATHS.productsList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ScenePayload>> =>
                handleRoute(ctx.scope, SceneEndpoint.PRODUCTS_LIST, async () => {
                    const input = parseBody(sceneProductListSchema, ctx.request)
                    const items = await rpc.sceneProductList(requireTenant(ctx.scope), input.sceneId ?? null)
                    return okResult(ctx.scope, { items }, SceneEndpoint.PRODUCTS_LIST)
                }),
        },
        {
            method: 'POST',
            path: SCENE_PATHS.productsUpsert,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ScenePayload>> =>
                handleRoute(ctx.scope, SceneEndpoint.PRODUCTS_UPSERT, async () => {
                    const input = parseBody(sceneProductUpsertSchema, ctx.request)
                    const data = await rpc.sceneProductUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, SceneEndpoint.PRODUCTS_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: SCENE_PATHS.productsDelete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ScenePayload>> =>
                handleRoute(ctx.scope, SceneEndpoint.PRODUCTS_DELETE, async () => {
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.sceneProductDelete(requireTenant(ctx.scope), id)
                    return okResult(ctx.scope, data, SceneEndpoint.PRODUCTS_DELETE)
                }),
        },
    ]
}
