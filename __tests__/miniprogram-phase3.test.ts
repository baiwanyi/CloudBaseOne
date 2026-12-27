/**
 * 周期三端侧测试：校验 8 个分包页分层契约、顾客态服务身份注入与本地购物车行为。
 * 复用约定：以 wx mock 驱动 services/mall 纯前端逻辑，静态断言页面不直连网关与不传身份字段。
 * 关键约束：端侧不传 tenant_id/customer_id；无 scene_token 时拒绝顾客态请求；售罄 SKU 不可加购。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const wxMock = vi.hoisted(() => ({
    getStorageSync: vi.fn((_key: string) => ''),
    setStorageSync: vi.fn(),
    removeStorageSync: vi.fn(),
    getNetworkType: vi.fn(() => ({ networkType: 'wifi' })),
    onNetworkStatusChange: vi.fn(),
    checkSession: vi.fn((opts: { success: () => void }) => opts.success()),
    login: vi.fn((opts: { success: (r: { code: string }) => void }) => opts.success({ code: 'wx-code' })),
    request: vi.fn(),
}))

const appMock = vi.hoisted(() => ({
    globalData: {
        sceneCode: 'MALL001',
        sceneToken: 'a'.repeat(64),
        responsive: null as unknown,
        precache: {} as Record<string, unknown>,
        loginReady: null as Promise<unknown> | null,
    },
}))

const storage = new Map<string, unknown>()

beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    storage.clear()
    wxMock.getStorageSync.mockImplementation((key: string) => (storage.has(key) ? storage.get(key) : ''))
    wxMock.setStorageSync.mockImplementation((key: string, value: unknown) => {
        storage.set(key, value)
    })
    wxMock.removeStorageSync.mockImplementation((key: string) => {
        storage.delete(key)
    })
    appMock.globalData.sceneCode = 'MALL001'
    appMock.globalData.sceneToken = 'a'.repeat(64)
    vi.stubGlobal('wx', wxMock)
    vi.stubGlobal('getApp', () => appMock)
    vi.stubGlobal('Behavior', (config: unknown) => config)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

const PAGES = [
    'packages/mall/cart/index',
    'packages/mall/address/index',
    'packages/mall/pay/index',
    'packages/mall/orders/index',
    'packages/mall/logistics/index',
    'packages/mall/aftersale/index',
    'packages/mall/review/index',
    'packages/business/member/index',
    'packages/growth/collection/index',
    'packages/growth/agent/index',
]

describe('周期三分包页面分层契约', () => {
    it('app.json 注册 10 个分包页且页面文件齐备', () => {
        const app = JSON.parse(read('miniprogram/app.json')) as { subpackages: Array<{ root: string; pages: string[] }> }
        const registered = app.subpackages.flatMap((pkg) => pkg.pages.map((page) => `${pkg.root}/${page}`))
        for (const page of PAGES) {
            expect(registered).toContain(page)
            expect(read(`miniprogram/${page}.js`).length).toBeGreaterThan(0)
            expect(read(`miniprogram/${page}.wxml`).length).toBeGreaterThan(0)
            expect(read(`miniprogram/${page}.json`).length).toBeGreaterThan(0)
        }
    })

    it('页面仅经 services 访问接口，不传 tenant_id/customer_id，不含内部密钥', () => {
        for (const page of PAGES) {
            const source = read(`miniprogram/${page}.js`)
            expect(source).not.toContain('postPublic(')
            expect(source).not.toContain('post(')
            expect(source).not.toMatch(/INTERNAL_KEY|_SECRET|apiKey/i)
            expect(source).not.toMatch(/tenant_id|customer_id/)
        }
        const customerService = read('miniprogram/services/mall/customer.js')
        expect(customerService).toContain('getSceneToken')
        expect(customerService).toContain('ensureLoginSession')
        expect(customerService).not.toContain('tenant_id')
        const growthService = read('miniprogram/services/growth/index.js')
        expect(growthService).toContain('customerAuth')
        expect(growthService).not.toContain('tenant_id')
    })
})

describe('顾客态服务身份注入', () => {
    it('无 scene_token 时直接拒绝顾客态请求，不发起网络调用', async () => {
        appMock.globalData.sceneToken = null
        const customer = await import('../miniprogram/services/mall/customer.js')
        await expect(customer.fetchOrders()).rejects.toThrow('请先扫描商城场景码')
        expect(wxMock.request).not.toHaveBeenCalled()
    })

    it('携带 sceneToken 与 wxLoginCode 调用订单端点且不接受伪造顾客编号', async () => {
        const scene = await import('../miniprogram/utils/scene.js')
        scene.setSceneToken('a'.repeat(64))
        const customer = await import('../miniprogram/services/mall/customer.js')
        wxMock.request.mockImplementation((options: {
            url: string
            data: Record<string, unknown>
            success: (res: { statusCode: number; data: unknown }) => void
            complete: () => void
        }) => {
            queueMicrotask(() => {
                options.success({ statusCode: 200, data: { result: { items: [] } } })
                options.complete()
            })
            return { abort: vi.fn() }
        })
        await expect(customer.fetchOrders()).resolves.toEqual({ items: [] })
        const call = wxMock.request.mock.calls[0][0]
        expect(call.url).toContain('/order/public/mall/orders')
        expect(call.data['sceneToken']).toBe('a'.repeat(64))
        expect(call.data['wxLoginCode']).toBe('wx-code')
        expect(call.data['customerId']).toBeUndefined()
    })
})

describe('本地单门店购物车', () => {
    it('加购、同 SKU 递增、改数量、删除与清空均绑定场景码', async () => {
        const cart = await import('../miniprogram/services/mall/cart.js')
        const item = { id: 7, title: '拿铁' }
        const sku = {
            id: 11, specName: '中杯', specValue: '热', priceCents: 1800, stock: 10, stockState: 'SUFFICIENT',
        }
        cart.addCartLine(sku, 1, item)
        cart.addCartLine(sku, 2, item)
        expect(cart.getCart()).toHaveLength(1)
        expect(cart.getCart()[0]).toMatchObject({ skuId: 11, quantity: 3, sceneCode: 'MALL001' })
        cart.updateCartQuantity(11, 5)
        expect(cart.getCart()[0].quantity).toBe(5)
        cart.removeCartLine(11)
        expect(cart.getCart()).toHaveLength(0)
        cart.addCartLine(sku, 1, item)
        expect(cart.clearCart()).toHaveLength(0)
    })

    it('售罄 SKU 不可加购', async () => {
        const cart = await import('../miniprogram/services/mall/cart.js')
        expect(() => cart.addCartLine(
            { id: 12, priceCents: 1000, stock: 0, stockState: 'SOLD_OUT' },
            1,
            { id: 8, title: '售罄商品' },
        )).toThrow('该商品已售罄')
    })
})
