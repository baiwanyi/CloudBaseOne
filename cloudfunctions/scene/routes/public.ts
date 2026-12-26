/**
 * 场景域公开只读路由：供小程序按场景读取商品列表与解析场景价。
 * 复用约定：免会话，仅 publicGuards 限流与租户解析；仅返回上架商品的场景配置。
 * 关键约束：不暴露租户内部字段与佣金信息；场景价未配置时返回 null 由消费端回退 SKU 价。
 */
import { z } from 'zod'
import { parseBody } from './fields'
import { handleRoute, publicGuards, SCENE_PATHS, type SceneRoute } from './shared'
import type { SceneRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ScenePublicEndpoint } from '../../../modules/scene/scene.contracts'
import { okResult, SceneRequestError, type ScenePayload } from '../lib/response'
import { requireTenant } from '../middleware'

const sceneIdSchema = z.object({ sceneId: z.number().int().positive() })
const resolveSchema = z.object({
    sceneId: z.number().int().positive(),
    spuId: z.number().int().positive(),
})
const codeSchema = z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9_-]{4,32}$/u, '场景码格式不合法'),
})

export function createPublicRoutes(rpc: SceneRpc): readonly SceneRoute[] {
    const guards = publicGuards()
    return [
        {
            method: 'POST',
            path: SCENE_PATHS.publicProductsList,
            guards,
            handler: async (ctx): Promise<DispatchResult<ScenePayload>> =>
                handleRoute(ctx.scope, ScenePublicEndpoint.PRODUCTS_LIST, async () => {
                    const input = parseBody(sceneIdSchema, ctx.request)
                    const items = await rpc.publicProducts(requireTenant(ctx.scope), input.sceneId)
                    return okResult(ctx.scope, { items }, ScenePublicEndpoint.PRODUCTS_LIST)
                }),
        },
        {
            method: 'POST',
            path: SCENE_PATHS.publicProductResolve,
            guards,
            handler: async (ctx): Promise<DispatchResult<ScenePayload>> =>
                handleRoute(ctx.scope, ScenePublicEndpoint.PRODUCT_RESOLVE, async () => {
                    const input = parseBody(resolveSchema, ctx.request)
                    const item = await rpc.publicResolve(requireTenant(ctx.scope), input.sceneId, input.spuId)
                    return okResult(ctx.scope, { item }, ScenePublicEndpoint.PRODUCT_RESOLVE)
                }),
        },
        {
            method: 'POST',
            path: SCENE_PATHS.publicCodeResolve,
            guards,
            handler: async (ctx): Promise<DispatchResult<ScenePayload>> =>
                handleRoute(ctx.scope, ScenePublicEndpoint.CODE_RESOLVE, async () => {
                    const input = parseBody(codeSchema, ctx.request)
                    const item = await rpc.publicCodeResolve(input.code)
                    if (item === null) throw new SceneRequestError(404, 'SCENE_INVALID', '场景码无效或已过期')
                    return okResult(ctx.scope, { item }, ScenePublicEndpoint.CODE_RESOLVE)
                }),
        },
    ]
}
