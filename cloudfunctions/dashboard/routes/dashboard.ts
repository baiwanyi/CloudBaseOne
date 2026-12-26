/**
 * 经营看板路由：单请求预拉取聚合、统计/预估查询与内部日聚合/预估/告警触发。
 * 复用约定：入参经 zod 校验，数据经 DashboardRpc；管理面按 dashboard:read，内部面按内部密钥。
 * 关键约束：预拉取一次聚合多域数据避免多次往返；所有金额与统计由服务端重算。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { handleRoute, DASHBOARD_PATHS, internalGuards, readGuards, type DashboardRoute } from './shared'
import type { DashboardRpc } from '../lib/rpc'
import { DashboardEndpoint } from '../../../modules/dashboard/dashboard.contracts'
import { defaultPrefetchCache, type PrefetchCache } from '../lib/prefetch-cache'
import { DashboardRequestError, okResult, type DashboardPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const limitSchema = z.object({ limit: z.number().int().min(1).max(100).default(30) })
const dateSchema = z.object({ date: z.string().trim().min(1).max(40) })
const forecastGenerateSchema = z.object({
    date: z.string().trim().min(1).max(40),
    horizonDays: z.number().int().min(1).max(30).default(7),
})
const alertRaiseSchema = z.object({
    alertType: z.enum(['SALES_DROP', 'FORECAST_DEVIATION', 'STOCK_HEALTH', 'REFUND_SPIKE']),
    severity: z.enum(['INFO', 'WARN', 'CRITICAL']),
    message: z.string().trim().min(1).max(512),
})

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new DashboardRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}

export function createDashboardRoutes(
    rpc: DashboardRpc,
    cache: PrefetchCache = defaultPrefetchCache,
): readonly DashboardRoute[] {
    return [
        {
            method: 'POST',
            path: DASHBOARD_PATHS.adminPrefetch,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<DashboardPayload>> =>
                handleRoute(ctx.scope, DashboardEndpoint.PREFETCH, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const snapshot = await cache.load(tenantId, async () => {
                        const [dailyStats, forecasts, alerts, sceneStats] = await Promise.all([
                            rpc.dailyStatsList(tenantId, 30),
                            rpc.forecastSnapshotList(tenantId, 30),
                            rpc.analysisAlertList(tenantId, { limit: 30 }),
                            rpc.sceneDailyStatsList(tenantId, 30),
                        ])
                        return {
                            dailyStats: (dailyStats as { items: unknown }).items,
                            forecasts: (forecasts as { items: unknown }).items,
                            alerts: (alerts as { data: unknown }).data,
                            sceneStats: (sceneStats as { items: unknown }).items,
                        }
                    })
                    return okResult(ctx.scope, snapshot, DashboardEndpoint.PREFETCH)
                }),
        },
        {
            method: 'POST',
            path: DASHBOARD_PATHS.adminStats,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<DashboardPayload>> =>
                handleRoute(ctx.scope, DashboardEndpoint.STATS, async () => {
                    const { limit } = parseBody(limitSchema, ctx.request)
                    const data = await rpc.dailyStatsList(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, DashboardEndpoint.STATS)
                }),
        },
        {
            method: 'POST',
            path: DASHBOARD_PATHS.adminForecast,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<DashboardPayload>> =>
                handleRoute(ctx.scope, DashboardEndpoint.FORECAST, async () => {
                    const { limit } = parseBody(limitSchema, ctx.request)
                    const data = await rpc.forecastSnapshotList(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, DashboardEndpoint.FORECAST)
                }),
        },
        {
            method: 'POST',
            path: DASHBOARD_PATHS.internalDailyStatsSnapshot,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<DashboardPayload>> =>
                handleRoute(ctx.scope, DashboardEndpoint.INTERNAL_DAILY_STATS_SNAPSHOT, async () => {
                    const input = parseBody(dateSchema, ctx.request)
                    const tenantId = requireTenant(ctx.scope)
                    const data = await rpc.dailyStatsSnapshot(tenantId, input.date)
                    cache.invalidate(tenantId)
                    return okResult(ctx.scope, data, DashboardEndpoint.INTERNAL_DAILY_STATS_SNAPSHOT)
                }),
        },
        {
            method: 'POST',
            path: DASHBOARD_PATHS.internalForecastGenerate,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<DashboardPayload>> =>
                handleRoute(ctx.scope, DashboardEndpoint.INTERNAL_FORECAST_GENERATE, async () => {
                    const input = parseBody(forecastGenerateSchema, ctx.request)
                    const tenantId = requireTenant(ctx.scope)
                    const data = await rpc.forecastSnapshotGenerate(tenantId, input.date, input.horizonDays)
                    cache.invalidate(tenantId)
                    return okResult(ctx.scope, data, DashboardEndpoint.INTERNAL_FORECAST_GENERATE)
                }),
        },
        {
            method: 'POST',
            path: DASHBOARD_PATHS.internalAlertRaise,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<DashboardPayload>> =>
                handleRoute(ctx.scope, DashboardEndpoint.INTERNAL_ALERT_RAISE, async () => {
                    const input = parseBody(alertRaiseSchema, ctx.request)
                    const tenantId = requireTenant(ctx.scope)
                    const data = await rpc.analysisAlertRaise(tenantId, input)
                    cache.invalidate(tenantId)
                    return okResult(ctx.scope, data, DashboardEndpoint.INTERNAL_ALERT_RAISE)
                }),
        },
    ]
}
