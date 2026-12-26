/**
 * 路由公共构造：经营看板函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：管理面按 dashboard:read 鉴权，内部面按内部管理密钥鉴权；租户由固定单租户回填。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import { PermissionCode } from '@packages/contracts'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { normalizeRouteError, type DashboardPayload } from '../lib/response'
import {
    createCidrGuard,
    createInternalGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type DashboardScope,
} from '../middleware'

export type DashboardRoute = RouteDefinition<DashboardScope, DashboardPayload>

/** 管理读守卫组合：来源 → JSON → 限流 → 会话 dashboard:read → 租户 */
export function readGuards(): readonly HttpGuard<DashboardScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createSessionGuard(PermissionCode.DASHBOARD_READ),
        createTenantGuard(),
    ]
}

/** 内部守卫组合：来源 → JSON → 限流 → 内部密钥 → 租户 */
export function internalGuards(): readonly HttpGuard<DashboardScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('internal'),
        createInternalGuard(),
        createTenantGuard(),
    ]
}

export function handleRoute(
    scope: DashboardScope,
    action: string,
    run: () => Promise<DispatchResult<DashboardPayload>>,
): Promise<DispatchResult<DashboardPayload>> {
    scope.action = action
    return run()
}

export const dashboardNormalizer = createEnvelopeNormalizer<DashboardPayload, DashboardScope>({
    mapError: (error, scope): NormalizedFailure<DashboardPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<DashboardPayload> => normalizeRouteError(error, scope),
})

/** 函数内路由路径：与 pathPrefix=/dashboard 拼接后对应契约端点 */
export const DASHBOARD_PATHS = {
    adminPrefetch: '/admin/prefetch',
    adminStats: '/admin/stats',
    adminForecast: '/admin/forecast',
    internalDailyStatsSnapshot: '/internal/daily-stats/snapshot',
    internalForecastGenerate: '/internal/forecast/generate',
    internalAlertRaise: '/internal/alert/raise',
} as const
