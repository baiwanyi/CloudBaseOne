/**
 * 路由公共构造：场景值分销与接龙收款函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：全部端点需会话鉴权，读用 SCENE_READ、写用 SCENE_UPDATE；租户由固定单租户回填。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import type { SessionAuthStore } from '../lib/session-auth'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { ScenePermission } from '../../../modules/scene/scene.contracts'
import { normalizeRouteError, type ScenePayload } from '../lib/response'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type SceneScope,
} from '../middleware'

export type SceneRoute = RouteDefinition<SceneScope, ScenePayload>

/** 读取类守卫组合：来源 → JSON → 限流 → 会话 SCENE_READ → 租户 */
/** 公开只读守卫：限流与固定单租户，不校验会话与权限码；数据过滤由公开 RPC 强制 */
export function publicGuards(): readonly HttpGuard<SceneScope>[] {
    return [createRateGuard('public'), createTenantGuard()]
}

export function readGuards(store: SessionAuthStore): readonly HttpGuard<SceneScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createSessionGuard(ScenePermission.READ, store),
        createTenantGuard(),
    ]
}

/** 写入类守卫组合：来源 → JSON → 限流 → 会话 SCENE_UPDATE → 租户 */
export function writeGuards(store: SessionAuthStore): readonly HttpGuard<SceneScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('write'),
        createSessionGuard(ScenePermission.UPDATE, store),
        createTenantGuard(),
    ]
}

export function handleRoute(
    scope: SceneScope,
    action: string,
    run: () => Promise<DispatchResult<ScenePayload>>,
): Promise<DispatchResult<ScenePayload>> {
    scope.action = action
    return run()
}

export const sceneNormalizer = createEnvelopeNormalizer<ScenePayload, SceneScope>({
    mapError: (error, scope): NormalizedFailure<ScenePayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<ScenePayload> => normalizeRouteError(error, scope),
})

/** 函数内路由路径：与 pathPrefix=/scene 拼接后对应契约端点 */
export const SCENE_PATHS = {
    productsList: '/products/list',
    productsUpsert: '/products/upsert',
    productsDelete: '/products/delete',
    publicProductsList: '/public/products/list',
    publicProductResolve: '/public/products/resolve',
} as const
