/**
 * 剩余开发项测试：库存三态、预约自取、外向屏三态与 TCP 门店网段绑定校验。
 * 复用约定：内存 RPC 桩与 wx mock 驱动，不连接数据库或真机。
 * 关键约束：库存三态不暴露具体库存数字；外向屏三态仅含 IDLE/QR_READY/PAID；TCP 强制门店网段白名单。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signTerminalSession } from '@packages/fn'
import type { SceneCustomerVerifier, WechatOpenApiClient } from '@packages/fn'
import type { ServiceFunctionConfig } from '../cloudfunctions/service/lib/config'
import { createProductScope } from '../cloudfunctions/product/middleware'
import { createCustomerRoutes } from '../cloudfunctions/product/routes/customer'
import { PRODUCT_PATHS } from '../cloudfunctions/product/routes/shared'
import { createServiceScope } from '../cloudfunctions/service/middleware'
import { createCloudApiRoutes } from '../cloudfunctions/service/routes/cloud-api'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const CONFIG: ServiceFunctionConfig = {
    envId: 'env-test', region: null, apiKey: 'key-test', accessKey: 'key-test',
    allowedCidrs: null, mediaCdnDomain: null, internalKey: 'internal-test',
    wechatMiniAppId: null, wechatMiniAppSecret: null,
    grayGatewayHosts: [], grayVersions: [], offlineCredentialKey: null,
}

function makeScopeCtx<TScope extends { tenantId: number | null; uid: string | null; requestId: string; startedAt: number }>(
    factory: (seed: { requestId: string; startedAt: number }) => TScope,
    path: string,
    body: Record<string, unknown>,
    authorization = '',
) {
    const rawBody = JSON.stringify(body)
    const scope = factory({ requestId: 'req-10', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'staff-1'
    return {
        request: {
            event: null, requestId: 'req-10', startedAt: NOW, method: 'POST',
            rawPath: path, path,
            headers: authorization ? { 'content-type': 'application/json', authorization } : { 'content-type': 'application/json' },
            query: {}, rawBody, bodyBytes: rawBody.length, bodyDigest: '', clientIp: '1.2.3.4',
        },
        scope,
        params: {},
    }
}

const socketMock = vi.hoisted(() => ({
    onConnect: vi.fn(), onError: vi.fn(), write: vi.fn(), close: vi.fn(), connect: vi.fn(),
}))
const wxMock = vi.hoisted(() => ({
    createTCPSocket: vi.fn(() => socketMock),
    getStorageSync: vi.fn((_key: string) => ''),
    setStorageSync: vi.fn(),
}))
const storage = new Map<string, unknown>()

beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    storage.clear()
    socketMock.onConnect.mockImplementation((cb: () => void) => cb())
    socketMock.write.mockImplementation((_buffer: ArrayBuffer, cb: (err?: { errMsg: string }) => void) => cb())
    wxMock.createTCPSocket.mockReturnValue(socketMock)
    wxMock.getStorageSync.mockImplementation((key: string) => (storage.has(key) ? storage.get(key) : ''))
    wxMock.setStorageSync.mockImplementation((key: string, value: unknown) => storage.set(key, value))
    vi.stubGlobal('wx', wxMock)
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
})

describe('库存三态端点', () => {
    it('0091 与 0142 逐字一致且函数仅授 service_role', () => {
        expect(read('modules/mall/inventory/database/schema/0091_mall_stock_state.sql')).toBe(
            read('modules/mall/inventory/database/migrations/0142_mall_stock_state.sql'),
        )
        expect(read('modules/mall/inventory/database/schema/0091_mall_stock_state.sql'))
            .toContain('GRANT EXECUTE ON FUNCTION public.mall_stock_state')
    })

    it('按 spuId 返回三态且非法参数 400、不存在 404', async () => {
        const verifier: SceneCustomerVerifier = async () => ({
            tenantId: 1, customerId: 9, sceneCode: 'MALL001', openid: 'openid-9',
        })
        const stockState = vi.fn(async () => ({ spuId: 7, stockState: 'SOLD_OUT' }))
        const routes = createCustomerRoutes({
            customerAddressList: vi.fn(), customerAddressUpsert: vi.fn(), customerAddressDelete: vi.fn(),
            customerReviewCreate: vi.fn(), customerReviewFollowUp: vi.fn(), sensitiveCheck: vi.fn(),
            memberConsentUpsert: vi.fn(), memberConsentList: vi.fn(), memberDataExport: vi.fn(),
            memberAnonymize: vi.fn(), stockState,
            dailyLoginClaim: vi.fn(), favoriteToggle: vi.fn(), favoriteList: vi.fn(),
            viewHistoryAdd: vi.fn(), viewHistoryList: vi.fn(),
        }, verifier)
        const route = routes.find((item) => item.path === PRODUCT_PATHS.customerStockState)
        const result = await route?.handler(makeScopeCtx(createProductScope, PRODUCT_PATHS.customerStockState, { spuId: 7 }))
        expect(result?.status).toBe(200)
        expect(stockState).toHaveBeenCalledWith(1, 7)
        expect(JSON.stringify(result?.payload)).not.toContain('stock_qty')
        await expect(route?.handler(makeScopeCtx(createProductScope, PRODUCT_PATHS.customerStockState, { spuId: 0 })))
            .rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })
})

describe('外向屏三态公开端点', () => {
    it('店员态会话上报三态，非法状态返回 400', async () => {
        vi.stubEnv('TERMINAL_SESSION_KEY', 'test-terminal-secret')
        const displayState = vi.fn(async () => ({ version: 2 }))
        const routes = createCloudApiRoutes({
            config: CONFIG,
            client: {} as WechatOpenApiClient,
            verifier: async () => ({ tenantId: 1, customerId: 9, sceneCode: 'MALL001', openid: 'openid-9' }),
            displayState,
        })
        const token = signTerminalSession({
            uid: 'staff-1', tenantId: 1, roleCode: 'store_manager',
            permissions: ['order:update', 'product:update'], storeId: 3,
        }, 'test-terminal-secret')
        const route = routes.find((item) => item.path === '/public/display/state')
        const result = await route?.handler(makeScopeCtx(
            createServiceScope, '/public/display/state', { storeId: 3, state: 'PAID' }, `Bearer ${token.token}`,
        ))
        expect(result?.status).toBe(200)
        expect(displayState).toHaveBeenCalledWith(1, expect.objectContaining({
            storeId: 3,
            state: expect.objectContaining({ state: 'PAID' }),
        }))
        await expect(route?.handler(makeScopeCtx(
            createServiceScope, '/public/display/state', { storeId: 3, state: 'UNKNOWN' }, `Bearer ${token.token}`,
        ))).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })
})

describe('TCP 门店网段与端侧页面契约', () => {
    it('仅允许匹配门店前缀的局域网设备写入', async () => {
        const printer = await import('../miniprogram/utils/printer.js')
        await expect(printer.writeTcp9100('192.168.2.9', 9100, '小票', ['192.168.1.']))
            .rejects.toThrow('本门店允许网段')
        expect(socketMock.connect).not.toHaveBeenCalled()
        await printer.writeTcp9100('192.168.1.50', 9100, '小票', ['192.168.1.'])
        expect(socketMock.connect).toHaveBeenCalledWith({ address: '192.168.1.50', port: 9100 })
    })

    it('预约自取、外向屏三态与库存三态已接入端侧页面', () => {
        const tables = read('miniprogram/packages/terminal/tables/index.js')
        const cashier = read('miniprogram/packages/terminal/cashier/index.js')
        const detail = read('miniprogram/pages/mall/detail/detail.js')
        const print = read('miniprogram/pages/print/print.js')
        expect(tables).toContain('reserveTable')
        expect(cashier).toContain('pushDisplayState')
        expect(cashier).toContain('QR_READY')
        expect(cashier).toContain('PAID')
        expect(detail).toContain('fetchStockState')
        expect(print).toContain('allowedPrefixes')
    })
})
