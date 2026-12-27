/**
 * 场景域公开只读路由：场景码解析、微信登录身份推导与 ≤8 模块启动预拉取。
 * 复用约定：免会话仅 publicGuards 限流与租户解析；经 wx.login code 换 openid，由服务端推导 customer 与 tenant_id。
 * 关键约束：端侧不传 tenant_id；scene_token 绑定 openid 且 5 分钟有效；公开响应经字段白名单，不含成本与内部字段。
 */
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { parseBody } from './fields'
import { handleRoute, publicGuards, SCENE_PATHS, type SceneRoute } from './shared'
import type { SceneRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ScenePublicEndpoint } from '../../../modules/scene/scene.contracts'
import { getConfig, type SceneFunctionConfig } from '../lib/config'
import { defaultScenePrefetchCache, type ScenePrefetchCache } from '../lib/prefetch-cache'
import { okResult, SceneRequestError, type ScenePayload } from '../lib/response'
import { exchangeWxLoginCode, WechatLoginError } from '../lib/wechat-login'
import { requireTenant } from '../middleware'

const sceneIdSchema = z.object({ sceneId: z.number().int().positive() })
const resolveSchema = z.object({
    sceneId: z.number().int().positive(),
    spuId: z.number().int().positive(),
})
const codeSchema = z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9_-]{4,32}$/u, '场景码格式不合法'),
    wxLoginCode: z.string().trim().min(1).max(128).optional(),
})
const PREFETCH_MODULES = [
    'categories', 'products', 'scene', 'cartCount', 'userInfo', 'notifications', 'configs', 'banners',
] as const
const prefetchSchema = z.object({
    wxLoginCode: z.string().trim().min(1).max(128).optional(),
    sceneToken: z.string().regex(/^[a-f0-9]{64}$/u, '场景令牌格式不合法').optional(),
    sceneCode: z.string().trim().regex(/^[A-Za-z0-9_-]{4,32}$/u, '场景码格式不合法').optional(),
    modules: z.array(z.enum(PREFETCH_MODULES)).min(1).max(8).optional(),
})

async function resolveOpenid(
    config: SceneFunctionConfig,
    wxLoginCode: string,
    fetcher?: (input: string, init?: RequestInit) => Promise<Response>,
): Promise<string> {
    if (config.wechatMiniAppId === null || config.wechatMiniAppSecret === null) {
        throw new SceneRequestError(503, 'WECHAT_CREDENTIALS_MISSING', '微信登录凭据未配置')
    }
    try {
        const result = await exchangeWxLoginCode(wxLoginCode, {
            appId: config.wechatMiniAppId,
            appSecret: config.wechatMiniAppSecret,
        }, fetcher)
        return result.openid
    } catch (error) {
        if (error instanceof WechatLoginError) {
            throw new SceneRequestError(error.status, error.code, error.message)
        }
        throw error
    }
}

export function createPublicRoutes(
    rpc: SceneRpc,
    config?: SceneFunctionConfig,
    cache: ScenePrefetchCache = defaultScenePrefetchCache,
    loginFetcher?: (input: string, init?: RequestInit) => Promise<Response>,
): readonly SceneRoute[] {
    const guards = publicGuards()
    const activeConfig = (): SceneFunctionConfig => config ?? getConfig()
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
                    const tenantId = requireTenant(ctx.scope)
                    if (input.wxLoginCode) {
                        const openid = await resolveOpenid(activeConfig(), input.wxLoginCode, loginFetcher)
                        const identity = await rpc.identityResolve(input.code, openid, tenantId)
                        if (identity === null) throw new SceneRequestError(404, 'SCENE_INVALID', '场景码无效或已过期')
                        return okResult(ctx.scope, identity, ScenePublicEndpoint.CODE_RESOLVE)
                    }
                    const item = await rpc.publicCodeResolve(input.code)
                    if (item === null) throw new SceneRequestError(404, 'SCENE_INVALID', '场景码无效或已过期')
                    return okResult(ctx.scope, { item }, ScenePublicEndpoint.CODE_RESOLVE)
                }),
        },
        {
            method: 'POST',
            path: SCENE_PATHS.publicPrefetch,
            guards,
            handler: async (ctx): Promise<DispatchResult<ScenePayload>> =>
                handleRoute(ctx.scope, 'public.prefetch', async () => {
                    const input = parseBody(prefetchSchema, ctx.request)
                    const tenantId = requireTenant(ctx.scope)
                    let customerId: number | null = null
                    let isVerified = false
                    if (input.sceneToken) {
                        if (!input.wxLoginCode) {
                            throw new SceneRequestError(401, 'SCENE_TOKEN_INVALID', '缺少场景令牌绑定登录态')
                        }
                        const openid = await resolveOpenid(activeConfig(), input.wxLoginCode, loginFetcher)
                        const token = await rpc.tokenVerify(tenantId, input.sceneToken, openid)
                        if (token === null) throw new SceneRequestError(401, 'SCENE_TOKEN_INVALID', '场景令牌无效或已过期')
                        customerId = token.customerId
                        isVerified = true
                    }
                    const sceneCode = input.sceneCode || ''
                    const modules = [...(input.modules || PREFETCH_MODULES)].sort()
                    const sceneHash = createHash('sha256').update(sceneCode).digest('hex').slice(0, 16)
                    const cacheKey = `prefetch:${tenantId}:${sceneHash}:${customerId ?? 'anon'}:${modules.join(',')}`
                    const bundle = await cache.load(cacheKey, () => rpc.prefetchBundle(tenantId, sceneCode, customerId, modules))
                    return okResult(ctx.scope, {
                        ...bundle,
                        sceneToken: isVerified ? input.sceneToken : null,
                    }, 'public.prefetch')
                }),
        },
    ]
}
