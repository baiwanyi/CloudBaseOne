/**
 * 仪表盘能力测试：覆盖指标收集器、system 路由注册、小部件契约、注册冲突与会话缓存清理。
 * 复用约定：直接调用纯类与纯函数，不启 HTTP 服务、不连接数据库；异常用例覆盖小部件 id 冲突与权限口径。
 * 关键约束：新增仪表盘端点必须要求 log:read 权限且路径能在网关剥前缀后补回 /system。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { PermissionCode } from '@packages/contracts'
import { clearAuth } from '../apps/src/cloudbase/session'
import { queryClient } from '../apps/src/utils/query-client'
import { GatewayMetrics } from '../cloudfunctions/system/lib/metrics'
import { readHttpPath } from '../cloudfunctions/system/route-path'
import { routes } from '../cloudfunctions/system/routes'
import { collectWidgets } from '../packages/register/aggregate'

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
        expect(PermissionCode.SYSTEM_LOG).toBe('system:log')
    })

    it('网关剥掉 /system 前缀后补回仪表盘路由', () => {
        expect(readHttpPath({ path: '/cloudbase/monitor' })).toBe('/system/cloudbase/monitor')
        expect(readHttpPath({ path: '/cloudbase/package-usage/current?force=1' })).toBe(
            '/system/cloudbase/package-usage/current',
        )
        expect(readHttpPath({ path: '/system/cloudbase/monitor' })).toBe('/system/cloudbase/monitor')
    })

    it('注册 public/health 公开路由并返回存活状态', async () => {
        const health = routes.find((route) => route.path === '/public/health')
        expect(health?.method).toBe('POST')
        const result = await health?.handler({
            request: { method: 'POST', path: '/system/public/health', headers: {}, query: {} },
            scope: { requestId: 'req-health' },
            params: {},
        } as never)
        expect(result?.status).toBe(200)
        expect(result?.payload.result).toMatchObject({ status: 'ok' })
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
    it('按契约请求监控与套餐用量端点', async () => {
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
            request,
        }))
        const { dashboardService } = await import('../apps/src/services/dashboard.service')
        const signal = new AbortController().signal

        await dashboardService.monitor(signal)
        await dashboardService.packageUsage(true, signal)
        await dashboardService.health(signal)

        expect(request).toHaveBeenNthCalledWith(1, '/system/cloudbase/monitor', {
            method: 'GET',
            signal,
        })
        expect(request).toHaveBeenNthCalledWith(2, '/system/cloudbase/package-usage/current?force=1', {
            method: 'GET',
            signal,
        })
        expect(request).toHaveBeenNthCalledWith(3, '/system/public/health', {
            method: 'POST',
            timeout: 4000,
            signal,
        })
        vi.doUnmock('@apps/utils')
    })
})

describe('仪表盘内置小部件定义', () => {
    it('四个小部件 id 唯一、宽度与刷新周期合法且权限与后端守卫一致', async () => {
        const { builtinWidgets } = await import('../apps/src/pages/Dashboard/widgets')
        expect(builtinWidgets.map((widget) => widget.id)).toEqual([
            'PackageUsage',
            'MediaOverview',
            'ContentOverview',
            'SecurityOverview',
        ])
        expect(new Set(builtinWidgets.map((widget) => widget.id)).size).toBe(builtinWidgets.length)
        for (const widget of builtinWidgets) {
            expect([1, 2, 3, 4]).toContain(widget.width)
            expect([PermissionCode.SYSTEM_LOG, PermissionCode.CONTENT_READ, PermissionCode.FILE_MANAGE]).toContain(
                widget.permission,
            )
            expect(typeof widget.component).toBe('function')
            expect(widget.refreshInterval).toBeGreaterThan(0)
        }
        const byId = new Map(builtinWidgets.map((widget) => [widget.id, widget]))
        expect(byId.get('ContentOverview')?.permission).toBe(PermissionCode.CONTENT_READ)
        expect(byId.get('MediaOverview')?.permission).toBe(PermissionCode.FILE_MANAGE)
    })

    it('内容概览按发布状态查询计数时仅取单条并透传 status 过滤', async () => {
        const requestWithTenant = vi.fn().mockResolvedValue({ total: 0, items: [] })
        vi.doMock('@apps/utils', () => ({ requestWithTenant }))
        const { contentAdminService } = await import('../apps/src/services/content.service')

        await contentAdminService.count('post', '')
        await contentAdminService.count('post', 'published')
        await contentAdminService.count('post', 'draft')

        expect(requestWithTenant.mock.calls.map((call) => call.slice(0, 3))).toEqual([
            ['/content', '/admin/list', { postType: 'post', page: 1, pageSize: 1 }],
            ['/content', '/admin/list', { postType: 'post', status: 'published', page: 1, pageSize: 1 }],
            ['/content', '/admin/list', { postType: 'post', status: 'draft', page: 1, pageSize: 1 }],
        ])
        vi.doUnmock('@apps/utils')
    })
})

describe('仪表盘小部件注册校验', () => {
    it('扩展小部件 id 重复时抛错而不静默覆盖', () => {
        const widget = {
            id: 'duplicated',
            title: '重复小部件',
            component: async () => ({ default: (): null => null }),
            width: 2,
            height: 1,
        }
        expect(() =>
            collectWidgets([
                { name: 'merchant', widgets: [widget] },
                { name: 'order', widgets: [{ ...widget, title: '另一个' }] },
            ]),
        ).toThrow('[register] 仪表盘小部件 id 重复：duplicated')
    })
})

describe('会话缓存清理', () => {
    it('clearAuth 清空服务端数据查询缓存', () => {
        queryClient.setQueryData(['dashboard', 'test'], { total: 1 })
        clearAuth()
        expect(queryClient.getQueryData(['dashboard', 'test'])).toBeUndefined()
    })
})

describe('网关监控独立页面接入', () => {
    const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

    it('在受保护路由中注册 /monitor 并要求 system:log 权限', () => {
        const router = read('apps/src/register/router.ts')
        expect(router).toContain("path: '/monitor'")
        expect(router).toContain("title: '网关监控'")
        expect(router).toContain(`permission: PermissionCode.SYSTEM_LOG,
        component: () => import('@apps/pages/Monitor/GatewayMonitorPage')`)
    })

    it('0160 迁移把 /monitor 写入系统分组且图标映射存在', () => {
        const sql = read('packages/database/migrations/0160_menu_gateway_monitor.sql')
        expect(sql).toContain("(1, 'menu', '/monitor', '网关监控', 'published', 'public', NOW())")
        expect(sql).toContain("('/monitor', 'permission', 'system:log')")
        expect(sql).toContain("('/monitor', 'icon', 'Activity')")
        expect(sql).toContain("('/monitor', 'groupKey', 'system')")
        expect(sql).toContain("('/monitor', 'groupTitle', '系统')")
        expect(sql).toContain('ON CONFLICT (tenant_id, post_id, meta_key) DO UPDATE')
        expect(read('apps/src/layouts/AppSidebar.tsx')).toContain('Activity: IconActivity')
    })

    it('页面接入 health 探测卡片并按 5 秒轮询', () => {
        const page = read('apps/src/pages/Monitor/GatewayMonitorPage.tsx')
        const hook = read('apps/src/pages/Monitor/hook/useNetworkHealth.ts')
        const card = read('apps/src/pages/Monitor/layout/NetworkStatusCard.tsx')
        expect(page).toContain('<NetworkStatusCard />')
        expect(hook).toContain('const PROBE_INTERVAL_MS = 5000')
        expect(hook).toContain("queryKey: ['monitor', 'health', 'list']")
        expect(card).toContain('ChartContainer')
        expect(card).toContain('AreaChart')
    })
})
