/**
 * 经营看板云函数与页面测试：校验 0067/0068 同步、单请求预拉取聚合与内部触发端点。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：预拉取一次聚合四域数据；管理面按 dashboard:read，内部面按内部密钥。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DashboardRpc } from '../cloudfunctions/dashboard/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { DashboardEndpoint } from '../cloudfunctions/dashboard/dashboard.contracts'
import { createPrefetchCache } from '../cloudfunctions/dashboard/lib/prefetch-cache'
import { createDashboardScope, type DashboardScope } from '../cloudfunctions/dashboard/middleware'
import { buildRoutes } from '../cloudfunctions/dashboard/routes'
import { DASHBOARD_PATHS } from '../cloudfunctions/dashboard/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string, tenantId = 1): RouteContext<DashboardScope> {
    const scope = createDashboardScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = tenantId
    scope.uid = 'uid-1'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/admin/prefetch',
            path: '/admin/prefetch',
            headers: { 'content-type': 'application/json' },
            query: {},
            rawBody,
            bodyBytes: rawBody.length,
            bodyDigest: '',
            clientIp: '1.2.3.4',
        },
        scope,
        params: {},
    }
}

describe('经营看板数据模型', () => {
    it('0067/0118 与 0068/0119 逐字同步，四表 FORCE RLS 与幂等唯一键完整', () => {
        const domain = read('modules/mall/dashboard/database/schema/0067_dashboard_domain.sql')
        const rpc = read('modules/mall/dashboard/database/schema/0068_dashboard_rpc.sql')
        expect(domain).toBe(read('modules/mall/dashboard/database/migrations/0118_dashboard_domain.sql'))
        expect(rpc).toBe(read('modules/mall/dashboard/database/migrations/0119_dashboard_rpc.sql'))
        expect(domain).toContain("'daily_stats', 'forecast_snapshot', 'analysis_alert', 'forecast_deviation_reason'")
        expect(domain).toContain('CONSTRAINT uq_daily_stats UNIQUE (tenant_id, stat_date, channel, store_id)')
        expect(domain).toContain('CONSTRAINT uq_forecast_snapshot UNIQUE (tenant_id, forecast_date, horizon_days)')
        for (const signature of [
            'daily_stats_snapshot(bigint, text)',
            'daily_stats_list(bigint, integer)',
            'forecast_snapshot_generate(bigint, text, integer)',
            'forecast_snapshot_list(bigint, integer)',
            'forecast_deviation_add(bigint, jsonb)',
            'analysis_alert_raise(bigint, jsonb)',
            'analysis_alert_handle(bigint, jsonb)',
            'analysis_alert_list(bigint, jsonb)',
        ]) {
            expect(rpc).toContain(`'${signature}'`)
        }
        expect(rpc).toContain("COALESCE(NULLIF(btrim(p_forecast_date), '')::date")
    })
})

describe('经营看板路由与页面', () => {
    it('契约端点与装配路径一致，管理面与内部面守卫独立', () => {
        expect(DashboardEndpoint.PREFETCH).toBe(`/dashboard${DASHBOARD_PATHS.adminPrefetch}`)
        expect(DashboardEndpoint.INTERNAL_FORECAST_GENERATE).toBe(
            `/dashboard${DASHBOARD_PATHS.internalForecastGenerate}`,
        )
        const routes = buildRoutes({} as DashboardRpc, createPrefetchCache())
        expect(routes).toHaveLength(6)
        for (const route of routes) {
            expect(route.method).toBe('POST')
            expect(route.guards?.length).toBe(5)
        }
    })

    it('单请求预拉取聚合四域数据，内部触发按参数透传', async () => {
        const rpc = {} as DashboardRpc
        let forecastArgs: { tenantId: number; date: string; horizonDays: number } | null = null
        rpc.dailyStatsList = async () => ({ items: [{ statDate: '2026-12-20' }] })
        rpc.forecastSnapshotList = async () => ({ items: [{ id: 1 }] })
        rpc.analysisAlertList = async () => ({ data: [{ id: 2 }] })
        rpc.sceneDailyStatsList = async () => ({ items: [{ sceneCode: 'MALL2026' }] })
        rpc.forecastSnapshotGenerate = async (tenantId, date, horizonDays) => {
            forecastArgs = { tenantId, date, horizonDays }
            return { id: 3, predictedAmountCents: 1000 }
        }
        const routes = buildRoutes(rpc, createPrefetchCache())
        const prefetch = routes.find((item) => item.path === DASHBOARD_PATHS.adminPrefetch)
        const generate = routes.find((item) => item.path === DASHBOARD_PATHS.internalForecastGenerate)
        if (prefetch === undefined || generate === undefined) throw new Error('缺少看板路由')
        const result = await prefetch.handler(makeCtx('{}'))
        expect(result.status).toBe(200)
        expect(result.payload.result).toEqual({
            dailyStats: [{ statDate: '2026-12-20' }],
            forecasts: [{ id: 1 }],
            alerts: [{ id: 2 }],
            sceneStats: [{ sceneCode: 'MALL2026' }],
        })
        const generated = await generate.handler(makeCtx(JSON.stringify({ date: '2026-12-21', horizonDays: 7 })))
        expect(generated.status).toBe(200)
        expect(forecastArgs).toEqual({ tenantId: 1, date: '2026-12-21', horizonDays: 7 })
        await expect(generate.handler(makeCtx('{"horizonDays":99}'))).rejects.toMatchObject({ status: 400 })
    })

    it('预拉取短 Key 缓存按租户命中复用、并发合并并在内部写入成功后失效', async () => {
        const rpc = {} as DashboardRpc
        let statsCalls = 0
        rpc.dailyStatsList = async () => {
            statsCalls += 1
            return { items: [{ statDate: '2026-12-20', calls: statsCalls }] }
        }
        rpc.forecastSnapshotList = async () => ({ items: [] })
        rpc.analysisAlertList = async () => ({ data: [] })
        rpc.sceneDailyStatsList = async () => ({ items: [] })
        rpc.dailyStatsSnapshot = async () => ({ ok: true, data: { statDate: '2026-12-21' } })
        const routes = buildRoutes(rpc, createPrefetchCache())
        const prefetch = routes.find((item) => item.path === DASHBOARD_PATHS.adminPrefetch)
        const snapshot = routes.find((item) => item.path === DASHBOARD_PATHS.internalDailyStatsSnapshot)
        if (prefetch === undefined || snapshot === undefined) throw new Error('缺少看板路由')

        const [first, concurrent] = await Promise.all([
            prefetch.handler(makeCtx('{}')),
            prefetch.handler(makeCtx('{}')),
        ])
        expect(statsCalls).toBe(1)
        expect(concurrent.payload.result).toEqual(first.payload.result)
        const cached = await prefetch.handler(makeCtx('{}'))
        expect(statsCalls).toBe(1)
        expect(cached.payload.result).toEqual(first.payload.result)

        const otherTenant = await prefetch.handler(makeCtx('{}', 2))
        expect(statsCalls).toBe(2)
        expect(otherTenant.payload.result).not.toEqual(first.payload.result)

        const written = await snapshot.handler(makeCtx('{"date":"2026-12-21"}'))
        expect(written.status).toBe(200)
        const refreshed = await prefetch.handler(makeCtx('{}'))
        expect(statsCalls).toBe(3)
        expect(refreshed.payload.result).not.toEqual(first.payload.result)
    })

    it('Web 经营概览页、服务与菜单种子齐备且按 dashboard:read 授权', () => {
        const meta = read('modules/mall/dashboard/pages/overview/Overview.page.ts')
        const page = read('modules/mall/dashboard/pages/overview/OverviewPage.tsx')
        const service = read('modules/mall/dashboard/services/dashboard.service.ts')
        const seed = read('modules/mall/dashboard/database/seeds/0001_dashboard_menu_seed.sql')
        expect(meta).toContain('PermissionCode.DASHBOARD_READ')
        expect(page).toContain('dashboardService.prefetch')
        expect(page).toContain('经营预估快照')
        expect(service).toContain("'/dashboard/admin/prefetch'")
        expect(seed).toContain("('/dashboard/overview', 'permission', 'dashboard:read')")
    })
})
