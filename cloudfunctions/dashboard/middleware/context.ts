/**
 * 经营看板作用域：在公共字段之上承载租户、鉴权方式、动作与会话身份。
 * 复用约定：公共字段由 runtime 的 createBaseScope 生成，本模块只追加看板函数专属字段。
 * 关键约束：租户与 action 由守卫/路由回填，handler 不得绕过鉴权自行改写。
 */
import { createBaseScope } from 'cloudfunctionone/runtime/middleware'
import type { RequestScopeBase, ScopeSeed } from 'cloudfunctionone/runtime/middleware'

export type DashboardAuthMode = 'public' | 'session' | 'internal'

export interface DashboardScope extends RequestScopeBase {
    readonly startMono: number
    action: string
    tenantId: number | null
    authMode: DashboardAuthMode
    uid: string | null
    permissions: readonly string[]
}

export function createDashboardScope(seed: ScopeSeed): DashboardScope {
    return {
        ...createBaseScope(seed),
        startMono: performance.now(),
        action: 'dashboard/router',
        tenantId: null,
        authMode: 'public',
        uid: null,
        permissions: [],
    }
}

export function requireTenant(scope: DashboardScope): number {
    if (scope.tenantId === null) throw new Error('TENANT_MISSING')
    return scope.tenantId
}
