/**
 * 场景值分销与接龙收款作用域：在公共字段之上承载租户、鉴权方式、动作与会话身份。
 * 复用约定：公共字段由 runtime 的 createBaseScope 生成，本模块只追加商品函数专属字段。
 * 关键约束：租户与 action 由守卫/路由回填，handler 不得绕过鉴权自行改写。
 */
import { createBaseScope } from 'cloudfunctionone/runtime/middleware'
import type { RequestScopeBase, ScopeSeed } from 'cloudfunctionone/runtime/middleware'

export type SceneAuthMode = 'public' | 'session'

export interface SceneScope extends RequestScopeBase {
    readonly startMono: number
    action: string
    tenantId: string | null
    authMode: SceneAuthMode
    uid: string | null
    permissions: readonly string[]
}

export function createSceneScope(seed: ScopeSeed): SceneScope {
    return {
        ...createBaseScope(seed),
        startMono: performance.now(),
        action: 'scene/router',
        tenantId: null,
        authMode: 'public',
        uid: null,
        permissions: [],
    }
}

export function requireTenant(scope: SceneScope): string {
    if (scope.tenantId === null || scope.tenantId.length === 0) throw new Error('TENANT_MISSING')
    return scope.tenantId
}
