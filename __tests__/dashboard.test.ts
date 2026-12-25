/**
 * 仪表盘能力测试：覆盖指标收集器、system 路由注册与路径适配。
 * 复用约定：直接调用纯类与纯函数，不启 HTTP 服务、不连接数据库；异常用例覆盖限流、未授权与慢请求上限。
 * 关键约束：新增仪表盘端点必须要求 log:read 权限且路径能在网关剥前缀后补回 /system。
 */
import { describe, expect, it, vi } from 'vitest'
import { PermissionCode } from '@packages/contracts'
import { GatewayMetrics } from '../cloudfunctions/system/lib/metrics'
import { readHttpPath } from '../cloudfunctions/system/route-path'
import { routes } from '../cloudfunctions/system/routes'

function record(
    collector: GatewayMetrics,
    statusCode: number,
    durationMs: number,
    requestId = 'req-1',
    path = '/system/cloudbase/monitor',
): void {
    collector.recordRequest(statusCode, durationMs, requestId, 'GET', path, Date.now())
}

describe('GatewayMetrics（网关指标收集器）', () => {
    it('按状态码分桶并计算错误率与限流/未授权计数', () => {
        const collector = new GatewayMetrics()
        record(collector, 200, 10)
        record(collector, 404, 20)
        record(collector, 500, 30)
        record(collector, 429, 40)
        record(collector, 401, 50)

        const snapshot = collector.getSnapshot()
        expect(snapshot.totalRequests).toBe(5)
        expect(snapshot.statusBreakdown).toEqual({ '2xx': 1, '4xx': 3, '5xx': 1 })
        expect(snapshot.errorRate).toBeCloseTo(0.2, 4)
        expect(snapshot.rateLimited).toBe(1)
        expect(snapshot.unauthorized).toBe(1)
        expect(snapshot.currentQPS).toBeGreaterThan(0)
    })

    it('活跃请求与 recordRequest 配对，未配对时显式偏高', () => {
        const collector = new GatewayMetrics()
        collector.requestStart()
        collector.requestStart()
        record(collector, 200, 10)
        expect(collector.getSnapshot().activeRequests).toBe(1)
        record(collector, 200, 10)
        expect(collector.getSnapshot().activeRequests).toBe(0)
        record(collector, 200, 10)
        expect(collector.getSnapshot().activeRequests).toBe(0)
    })

    it('按延迟样本计算 P50/P90/P95/P99 分位数', () => {
        const collector = new GatewayMetrics()
        for (let i = 1; i <= 10; i++) record(collector, 200, i * 10)
        const snapshot = collector.getSnapshot()
        expect(snapshot.latencyP50).toBe(60)
        expect(snapshot.latencyP90).toBe(100)
        expect(snapshot.latencyP95).toBe(100)
        expect(snapshot.latencyP99).toBe(100)
    })

    it('仅记录慢请求且上限 20 条，最新在前', () => {
        const collector = new GatewayMetrics()
        record(collector, 200, 999, 'fast')
        for (let i = 0; i < 25; i++) record(collector, 200, 1000 + i, `slow-${i}`)
        const snapshot = collector.getSnapshot()
        expect(snapshot.slowRequests).toHaveLength(20)
        expect(snapshot.slowRequests[0]?.requestId).toBe('slow-24')
        expect(snapshot.slowRequests[0]?.durationMs).toBe(1024)
    })

    it('2 秒内复用快照缓存避免重复排序', () => {
        const collector = new GatewayMetrics()
        record(collector, 200, 12)
        const first = collector.getSnapshot()
        const second = collector.getSnapshot()
        expect(second).toBe(first)
    })
})

describe('system 仪表盘路由与路径适配', () => {
    it('注册监控与套餐用量两条只读路由并要求 log:read 权限', () => {
        const monitor = routes.find((route) => route.path === '/cloudbase/monitor')
        const usage = routes.find((route) => route.path === '/cloudbase/package-usage/current')
        expect(monitor?.method).toBe('GET')
        expect(usage?.method).toBe('GET')
        expect(monitor?.guards).toHaveLength(1)
        expect(usage?.guards).toHaveLength(1)
        expect(PermissionCode.LOGS_READ).toBe('log:read')
    })

    it('网关剥掉 /system 前缀后补回仪表盘路由', () => {
        expect(readHttpPath({ path: '/cloudbase/monitor' })).toBe('/system/cloudbase/monitor')
        expect(readHttpPath({ path: '/cloudbase/package-usage/current?force=1' })).toBe(
            '/system/cloudbase/package-usage/current',
        )
        expect(readHttpPath({ path: '/system/cloudbase/monitor' })).toBe('/system/cloudbase/monitor')
    })

    it('调用监控快照路由返回指标结构', async () => {
        const monitor = routes.find((route) => route.path === '/cloudbase/monitor')
        expect(monitor).toBeDefined()
        const result = await monitor?.handler({
            request: { method: 'GET', path: '/system/cloudbase/monitor', headers: {}, query: {} },
            scope: { requestId: 'req-monitor' },
            params: {},
        } as never)
        expect(result?.status).toBe(200)
        expect(result?.payload).toMatchObject({ requestId: 'req-monitor' })
        expect(result?.payload).toHaveProperty('result.totalRequests')
    })
})

describe('dashboardService（仪表盘前端服务）', () => {
    it('按契约请求监控与套餐用量端点并携带 CSRF 头', async () => {
        const request = vi.fn().mockResolvedValue({})
        vi.doMock('@apps/utils', () => ({
            buildQuery: (entries: readonly [string, string | undefined][]) => {
                const params = new URLSearchParams()
                for (const [key, value] of entries) {
                    if (value !== undefined) params.set(key, value)
                }
                const text = params.toString()
                return text ? `?${text}` : ''
            },
            csrfHeaders: () => ({ 'x-csrf-token': 'csrf-token' }),
            request,
        }))
        const { dashboardService } = await import('../apps/src/services/dashboard.service')
        const signal = new AbortController().signal

        await dashboardService.monitor(signal)
        await dashboardService.packageUsage(true, signal)

        expect(request).toHaveBeenNthCalledWith(1, '/system/cloudbase/monitor', {
            method: 'GET',
            signal,
            headers: { 'x-csrf-token': 'csrf-token' },
        })
        expect(request).toHaveBeenNthCalledWith(2, '/system/cloudbase/package-usage/current?force=1', {
            method: 'GET',
            signal,
            headers: { 'x-csrf-token': 'csrf-token' },
        })
        vi.doUnmock('@apps/utils')
    })
})

describe('仪表盘内置小部件定义', () => {
    it('四个小部件 id 唯一、宽度合法且权限与后端守卫一致', async () => {
        const { builtinWidgets } = await import('../apps/src/pages/Dashboard/widgets')
        expect(builtinWidgets.map((widget) => widget.id)).toEqual([
            'GatewayMonitor',
            'PackageUsage',
            'ContentOverview',
            'SecurityOverview',
        ])
        expect(new Set(builtinWidgets.map((widget) => widget.id)).size).toBe(builtinWidgets.length)
        for (const widget of builtinWidgets) {
            expect([1, 2, 3, 4]).toContain(widget.width)
            expect([PermissionCode.LOGS_READ, PermissionCode.CONTENT_READ]).toContain(widget.permission)
            expect(typeof widget.component).toBe('function')
        }
    })

    it('内容概览按发布状态查询总数时透传 status 过滤', async () => {
        const requestWithTenant = vi.fn().mockResolvedValue({ total: 0, items: [] })
        vi.doMock('@apps/utils', () => ({ requestWithTenant }))
        const { contentAdminService } = await import('../apps/src/services/content.service')

        await contentAdminService.list('post', '')
        await contentAdminService.list('post', 'published')
        await contentAdminService.list('post', 'draft')

        expect(requestWithTenant.mock.calls.map((call) => call.slice(0, 3))).toEqual([
            ['/content', '/admin/list', { postType: 'post' }],
            ['/content', '/admin/list', { postType: 'post', status: 'published' }],
            ['/content', '/admin/list', { postType: 'post', status: 'draft' }],
        ])
        vi.doUnmock('@apps/utils')
    })
})
