/**
 * P1 展示增强与打印协议收尾测试：校验经营看板/积分/外卖对账只读端点与 BLE MTU 分包。
 * 复用约定：内存 RPC 桩与 wx mock 驱动，不连接数据库或真机。
 * 关键约束：只读聚合按服务端 tenant_id 过滤；BLE 有效载荷以协商 MTU 减 3 字节 ATT 头为准，未协商回退 20。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServiceScope } from '../cloudfunctions/service/middleware'
import { createMiniViewRoutes } from '../cloudfunctions/service/routes/mini-view'
import type { RpcCaller } from '@packages/fn'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(path: string, body: Record<string, unknown>) {
    const rawBody = JSON.stringify(body)
    const scope = createServiceScope({ requestId: 'req-9', startedAt: NOW })
    scope.tenantId = 1
    return {
        request: {
            event: null,
            requestId: 'req-9',
            startedAt: NOW,
            method: 'POST',
            rawPath: path,
            path,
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

const wxMock = vi.hoisted(() => ({
    setBLEMTU: vi.fn(),
    createBLEConnection: vi.fn((opts: { success: () => void }) => opts.success()),
    closeBLEConnection: vi.fn((opts: { success?: () => void }) => opts.success?.()),
    writeBLECharacteristicValue: vi.fn((opts: { success: () => void }) => opts.success()),
}))

beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    wxMock.setBLEMTU.mockImplementation((opts: { success: (res: { mtu: number }) => void }) => opts.success({ mtu: 517 }))
    vi.stubGlobal('wx', wxMock)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('P1 经营只读端点', () => {
    it('看板聚合日统计、预估与告警，全部按服务端租户过滤', async () => {
        const callRpc = vi.fn(async (fn: string) => ({ fn }))
        const route = createMiniViewRoutes(callRpc)
            .find((item) => item.path === '/public/mini/dashboard')
        const result = await route?.handler(makeCtx('/public/mini/dashboard', {}))
        expect(result?.status).toBe(200)
        expect(callRpc).toHaveBeenCalledWith('daily_stats_list', { p_tenant_id: 1, p_limit: 30 })
        expect(callRpc).toHaveBeenCalledWith('forecast_snapshot_list', { p_tenant_id: 1, p_limit: 7 })
        expect(callRpc).toHaveBeenCalledWith('analysis_alert_list', { p_tenant_id: 1, p_query: { limit: 10 } })
    })

    it('积分简版与外卖对账按租户和日期读取', async () => {
        const callRpc: RpcCaller = vi.fn(async (fn: string) => ({ fn }))
        const routes = createMiniViewRoutes(callRpc)
        await routes.find((item) => item.path === '/public/mini/credit')
            ?.handler(makeCtx('/public/mini/credit', {}))
        await routes.find((item) => item.path === '/public/mini/takeout/reconcile')
            ?.handler(makeCtx('/public/mini/takeout/reconcile', { date: '2026-12-27' }))
        expect(callRpc).toHaveBeenCalledWith('credit_balance_get', { p_tenant_id: 1 })
        expect(callRpc).toHaveBeenCalledWith('credit_ledger_list', { p_tenant_id: 1, p_query: { limit: 20 } })
        expect(callRpc).toHaveBeenCalledWith('takeout_reconcile', { p_tenant_id: 1, p_date: '2026-12-27' })
    })

    it('外卖对账非法日期返回 400', async () => {
        const routes = createMiniViewRoutes(vi.fn(async () => ({})))
        await expect(routes.find((item) => item.path === '/public/mini/takeout/reconcile')
            ?.handler(makeCtx('/public/mini/takeout/reconcile', { date: 'invalid' })))
            .rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })
})

describe('P1 端侧页面契约', () => {
    it('app.json 注册经营看板/积分/外卖页且页面仅经 services 访问', () => {
        const app = JSON.parse(read('miniprogram/app.json')) as { subpackages: Array<{ root: string; pages: string[] }> }
        const registered = app.subpackages.flatMap((pkg) => pkg.pages.map((page) => `${pkg.root}/${page}`))
        for (const page of [
            'packages/business/dashboard/index',
            'packages/business/credit/index',
            'packages/business/takeout/index',
        ]) {
            expect(registered).toContain(page)
            const source = read(`miniprogram/${page}.js`)
            expect(source).toContain("from '../../../services/business'")
            expect(source).not.toContain('post(')
            expect(source).not.toMatch(/INTERNAL_KEY|_SECRET|apiKey/i)
        }
        expect(read('miniprogram/services/business/index.js')).toContain('/service/public/mini/dashboard')
    })

    it('打印页实现后台 5 秒中断延后到下次前台补打', () => {
        const js = read('miniprogram/pages/print/print.js')
        expect(js).toContain('onHide()')
        expect(js).toContain('_pendingPrintIds')
        expect(js).toContain('_inBackground')
    })
})

describe('BLE MTU 协商分包', () => {
    it('协商 MTU 517 时按 514 字节分包，未协商时回退 20 字节', async () => {
        const printer = await import('../miniprogram/utils/printer.js')
        const content = '杯贴内容'.repeat(60)
        await printer.connectBleAndWrite('dev-1', 'svc-1', 'char-1', content)
        expect(wxMock.setBLEMTU).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 'dev-1', mtu: 512 }))
        const calls = wxMock.writeBLECharacteristicValue.mock.calls
        expect(calls.length).toBeGreaterThan(0)
        expect(Math.max(...calls.map((call) => call[0].value.byteLength))).toBeLessThanOrEqual(514)
        expect(Math.max(...calls.map((call) => call[0].value.byteLength))).toBeGreaterThan(20)

        wxMock.writeBLECharacteristicValue.mockClear()
        wxMock.setBLEMTU.mockImplementation((opts: { fail: () => void }) => opts.fail())
        await printer.connectBleAndWrite('dev-1', 'svc-1', 'char-1', content)
        for (const call of wxMock.writeBLECharacteristicValue.mock.calls) {
            expect(call[0].value.byteLength).toBeLessThanOrEqual(20)
        }
    })
})
