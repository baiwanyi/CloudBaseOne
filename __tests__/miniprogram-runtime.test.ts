/**
 * 小程序端侧运行时测试：以 wx API mock 驱动请求层、预缓存、响应式、隐私授权与场景状态。
 * 复用约定：仅测试纯前端模块行为，不连接数据库或云函数网关，覆盖正常与异常路径。
 * 关键约束：端侧零密钥、不缓存价格库存、配额超限禁止 clearStorageSync、隐私未同意不得放行。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface WxRequestOptions {
    url: string
    method: string
    header: Record<string, string>
    data: unknown
    timeout: number
    success: (res: { statusCode: number; data: unknown }) => void
    fail: (error: { errMsg: string }) => void
    complete: () => void
}

const wxMock = vi.hoisted(() => ({
    onNetworkStatusChange: vi.fn(),
    getNetworkType: vi.fn(() => ({ networkType: 'wifi' })),
    getStorageSync: vi.fn((_key: string) => ''),
    setStorageSync: vi.fn(),
    clearStorageSync: vi.fn(),
    removeStorageSync: vi.fn(),
    setStorage: vi.fn(),
    removeStorage: vi.fn(),
    getStorageInfoSync: vi.fn(() => ({ currentSize: 0 })),
    request: vi.fn(),
    login: vi.fn(),
    checkSession: vi.fn(),
    getWindowInfo: vi.fn(() => ({ windowWidth: 375, windowHeight: 812 })),
    getSystemInfoSync: vi.fn(() => ({ SDKVersion: '3.5.0' })),
    onError: vi.fn(),
    onUnhandledRejection: vi.fn(),
    onPageNotFound: vi.fn(),
    getPrivacySetting: vi.fn(() => ({ needAuthorization: false })),
    onNeedPrivacyAuthorization: vi.fn(),
    openPrivacyContract: vi.fn(),
}))

const appMock = vi.hoisted(() => ({
    globalData: {
        sceneCode: '',
        sceneToken: null as string | null,
        precache: {} as Record<string, unknown>,
        responsive: null as unknown,
    },
}))

function requestResponse(statusCode: number, data: unknown) {
    wxMock.request.mockImplementation((options: WxRequestOptions) => {
        const task = { abort: vi.fn() }
        queueMicrotask(() => {
            options.success({ statusCode, data })
            options.complete()
        })
        return task
    })
}

function requestFailure(errMsg: string, times = 1) {
    let count = 0
    wxMock.request.mockImplementation((options: WxRequestOptions) => {
        const task = { abort: vi.fn() }
        queueMicrotask(() => {
            count++
            if (count <= times) options.fail({ errMsg })
            else options.success({ statusCode: 200, data: { result: { ok: true } } })
            options.complete()
        })
        return task
    })
}

const storageMap = new Map<string, unknown>()

beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    storageMap.clear()
    wxMock.getNetworkType.mockReturnValue({ networkType: 'wifi' })
    wxMock.getStorageSync.mockImplementation((key: string) => (storageMap.has(key) ? storageMap.get(key) : ''))
    wxMock.setStorageSync.mockImplementation((key: string, data: unknown) => {
        storageMap.set(key, data)
    })
    wxMock.removeStorageSync.mockImplementation((key: string) => {
        storageMap.delete(key)
    })
    wxMock.getStorageInfoSync.mockReturnValue({ currentSize: 0 })
    wxMock.setStorage.mockImplementation((options: { key: string; data: unknown; success?: () => void }) => {
        storageMap.set(options.key, options.data)
        options.success?.()
    })
    wxMock.removeStorage.mockImplementation((options: { key: string; success?: () => void }) => {
        storageMap.delete(options.key)
        options.success?.()
    })
    appMock.globalData = { sceneCode: '', sceneToken: null, precache: {}, responsive: null }
    vi.stubGlobal('wx', wxMock)
    vi.stubGlobal('getApp', () => appMock)
    vi.stubGlobal('Behavior', (config: unknown) => config)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('端侧格式化与日志清洗', () => {
    it('金额分转元、手机号脱敏、状态文案与日志控制字符清洗', async () => {
        const format = await import('../miniprogram/utils/format.js')
        expect(format.formatYuan(12345)).toBe('123.45')
        expect(format.formatYuan(0)).toBe('0.00')
        expect(format.maskPhone('13800138000')).toBe('138****8000')
        expect(format.maskPhone('12345')).toBe('')
        expect(format.orderStatusLabel('PENDING_PAY')).toBe('待支付')
        expect(format.orderStatusLabel('UNKNOWN')).toBe('未知状态')
        expect(format.sanitizeText('a\nb\tc\u0001d', 6)).toBe('a b c ')
    })
})

describe('网关请求层', () => {
    it('仅接受白名单 HTTPS 网关，解包 V4 result 并透传错误码', async () => {
        const request = await import('../miniprogram/utils/request.js')
        expect(request.setRuntimeGateway('http://cloudbaseone-d1goqvyky371438e7.service.tcloudbase.com')).toBe(false)
        expect(request.setRuntimeGateway('https://evil.example.com')).toBe(false)
        expect(request.setRuntimeGateway('https://cloudbaseone-d1goqvyky371438e7.service.tcloudbase.com/')).toBe(true)

        requestResponse(200, { result: { items: [1, 2] } })
        await expect(request.postPublic('/product/public/mall/home', {})).resolves.toEqual({ items: [1, 2] })
        expect(wxMock.request.mock.calls[0][0].timeout).toBe(5000)

        requestResponse(404, { code: 'SCENE_INVALID', message: '场景码无效或已过期' })
        await expect(request.postPublic('/scene/public/code/resolve', { code: 'MALL001' }))
            .rejects.toMatchObject({ code: 'SCENE_INVALID', status: 404 })
    })

    it('断网快速失败，读请求退避重试，非幂等写失败不重试', async () => {
        const request = await import('../miniprogram/utils/request.js')
        wxMock.getNetworkType.mockReturnValue({ networkType: 'none' })
        await expect(request.postPublic('/product/public/mall/home', {}))
            .rejects.toMatchObject({ code: 'NETWORK_ERROR' })
        expect(wxMock.request).not.toHaveBeenCalled()

        wxMock.getNetworkType.mockReturnValue({ networkType: 'wifi' })
        requestFailure('网络异常', 1)
        await expect(request.postPublic('/product/public/mall/home', {})).resolves.toEqual({ ok: true })
        expect(wxMock.request).toHaveBeenCalledTimes(2)

        wxMock.request.mockClear()
        requestFailure('网络异常', 10)
        await expect(request.postPublic('/order/public/mall/order/create', { orderNo: 'MALL1' }))
            .rejects.toMatchObject({ code: 'NETWORK_ERROR' })
        expect(wxMock.request).toHaveBeenCalledTimes(1)
    })

    it('并发 401 单飞刷新并回放等待队列', async () => {
        const request = await import('../miniprogram/utils/request.js')
        wxMock.getStorageSync.mockReturnValue('expired-token')
        const refresher = vi.fn(async () => {
            wxMock.getStorageSync.mockReturnValue('fresh-token')
            return 'fresh-token'
        })
        request.registerSessionRefresher(refresher)

        let calls = 0
        wxMock.request.mockImplementation((options: WxRequestOptions) => {
            calls++
            queueMicrotask(() => {
                if (calls <= 2) options.success({ statusCode: 401, data: { code: 'AUTH_EXPIRED', message: '令牌过期' } })
                else options.success({ statusCode: 200, data: { result: { ok: true } } })
                options.complete()
            })
            return { abort: vi.fn() }
        })
        const [first, second] = await Promise.all([
            request.post('/terminal/business/print/pending', {}),
            request.post('/terminal/business/print/pending', {}),
        ])
        expect(first).toEqual({ ok: true })
        expect(second).toEqual({ ok: true })
        expect(refresher).toHaveBeenCalledTimes(1)
    })

    it('同 requestId 在途请求取消时调用 RequestTask.abort', async () => {
        const request = await import('../miniprogram/utils/request.js')
        const abort = vi.fn()
        wxMock.request.mockImplementation((options: WxRequestOptions) => {
            abort.mockImplementation(() => {
                options.fail({ errMsg: 'request:fail abort' })
                options.complete()
            })
            return { abort }
        })
        const promise = request.postPublic('/order/public/mall/order/create', {}, { requestId: 'prefetch:order' })
        await vi.waitFor(() => {
            request.abortRequest('prefetch:order')
            expect(abort).toHaveBeenCalledTimes(1)
        })
        await expect(promise).rejects.toBeDefined()
    })
})

describe('预缓存引擎', () => {
    it('仅缓存白名单静态模块，价格/商品域直接实时请求', async () => {
        const precache = await import('../miniprogram/utils/precache.js')
        const syncFn = vi.fn(async () => ({ items: ['banner'] }))
        const first = await precache.load({ domain: 'banners', key: 'home', syncFn })
        const second = await precache.load({ domain: 'banners', key: 'home', syncFn })
        expect(first).toEqual({ items: ['banner'] })
        expect(second).toEqual({ items: ['banner'] })
        expect(syncFn).toHaveBeenCalledTimes(1)
        expect(wxMock.setStorageSync).toHaveBeenCalled()

        const live = vi.fn(async () => ({ items: [{ priceCents: 100 }] }))
        await precache.load({ domain: 'products', key: 'home', syncFn: live })
        await precache.load({ domain: 'products', key: 'home', syncFn: live })
        expect(live).toHaveBeenCalledTimes(2)
    })

    it('过期项先返旧值并后台刷新，按命名空间失效清理', async () => {
        const precache = await import('../miniprogram/utils/precache.js')
        appMock.globalData.sceneCode = 'MALL001'
        await precache.load({ domain: 'configs', key: 'announcements', syncFn: async () => ({ version: 'v1' }), ttl: 300, version: 'v1' })
        const index = storageMap.get('precacheIdx') as {
            items: Record<string, { expiresAt: number; version: string }>
        }
        const fullKey = Object.keys(index.items)[0]
        index.items[fullKey].expiresAt = Date.now() - 1000
        storageMap.set('precacheIdx', index)
        storageMap.set(fullKey, { version: 'old' })
        appMock.globalData.precache = {}

        const refresh = vi.fn(async () => ({ version: 'v2' }))
        const stale = await precache.load({ domain: 'configs', key: 'announcements', syncFn: refresh, ttl: 300, version: 'v2' })
        expect(stale).toEqual({ version: 'old' })
        await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
        precache.invalidateNamespace('MALL001')
        expect(storageMap.has(fullKey)).toBe(false)
    })

    it('Storage 配额超限降级为仅内存且不调用 clearStorageSync', async () => {
        const precache = await import('../miniprogram/utils/precache.js')
        wxMock.getStorageInfoSync.mockReturnValue({ currentSize: 10 * 1024 * 1024 })
        wxMock.setStorageSync.mockImplementation(() => {
            throw new Error('exceed storage quota')
        })
        const result = await precache.load({ domain: 'categories', key: 'tree', syncFn: async () => [{ id: 1 }] })
        expect(result).toEqual([{ id: 1 }])
        expect(wxMock.setStorageSync).toHaveBeenCalled()
        expect(wxMock.clearStorageSync).not.toHaveBeenCalled()
    })

    it('弱网与离线只读，不发起预取写入', async () => {
        const precache = await import('../miniprogram/utils/precache.js')
        wxMock.getNetworkType.mockReturnValue({ networkType: '3g' })
        const syncFn = vi.fn(async () => ({}))
        await precache.load({ domain: 'banners', key: 'home', syncFn })
        expect(syncFn).toHaveBeenCalledTimes(1)
        expect(wxMock.setStorageSync).not.toHaveBeenCalled()
        await precache.prefetch([{ domain: 'banners', key: 'home', path: '/content/public/mini-program/items' }])
        expect(wxMock.request).not.toHaveBeenCalled()
    })
})

describe('响应式断点与滞回', () => {
    it('按 768/992/1200/1920 断点判定设备类并抑制 ±16px 抖动', async () => {
        const responsive = await import('../miniprogram/utils/responsive.js')
        expect(responsive.computeResponsive(375, 812)).toMatchObject({ breakpoint: 'xs', deviceClass: 'phone' })
        expect(responsive.computeResponsive(1024, 768)).toMatchObject({ breakpoint: 'md', deviceClass: 'tablet', orientation: 'landscape' })
        expect(responsive.computeResponsive(1440, 900)).toMatchObject({ breakpoint: 'lg', deviceClass: 'pc' })
        expect(responsive.computeResponsive(990, 900, 'md').breakpoint).toBe('md')
        expect(responsive.computeResponsive(970, 900, 'md').breakpoint).toBe('sm')
        expect(responsive.computeResponsive(1008, 900, 'sm').breakpoint).toBe('sm')
        expect(responsive.computeResponsive(1009, 900, 'sm').breakpoint).toBe('md')
    })
})

describe('隐私授权同步', () => {
    it('needAuthorization 为真时禁止放行，同意按钮回调后发布已同意状态', async () => {
        const privacy = await import('../miniprogram/utils/privacy.js')
        const resolve = vi.fn()
        wxMock.getPrivacySetting.mockImplementation((options: {
            success: (r: { needAuthorization: boolean }) => void
        }) => options.success({ needAuthorization: true }))
        wxMock.onNeedPrivacyAuthorization.mockImplementation((listener: (r: unknown) => void) => listener(resolve))
        privacy.installPrivacyListener()
        await expect(privacy.ensurePrivacyAuthorization()).resolves.toBe(false)
        privacy.handleAgreePrivacy()
        expect(resolve).toHaveBeenCalledWith({
            buttonId: 'agreePrivacyAuthorization', event: 'agree', reason: '',
        })
        wxMock.getPrivacySetting.mockImplementation((options: {
            success: (r: { needAuthorization: boolean }) => void
        }) => options.success({ needAuthorization: false }))
        await expect(privacy.ensurePrivacyAuthorization()).resolves.toBe(true)
    })
})

describe('场景码状态管理', () => {
    it('切换场景码清空购物车与顾客编号，清理令牌与预缓存命名空间', async () => {
        const scene = await import('../miniprogram/utils/scene.js')
        appMock.globalData.sceneCode = 'OLD001'
        wxMock.checkSession.mockImplementation((opts: { success: () => void }) => opts.success())
        wxMock.login.mockImplementation((opts: { success: (r: { code: string }) => void }) => opts.success({ code: 'wx-code' }))
        requestResponse(200, {
            result: {
                item: { code: 'MALL001', codeType: 'MALL' },
                sceneToken: 'token-1',
                customerId: 9,
            },
        })
        const result = await scene.bindSceneCode('MALL001')
        expect(result.sceneToken).toBe('token-1')
        expect(scene.getSceneToken()).toBe('token-1')
        expect(wxMock.removeStorageSync).toHaveBeenCalledWith('mallCart')
        expect(wxMock.removeStorageSync).toHaveBeenCalledWith('mallCustomerId')
        scene.clearSceneState()
        expect(scene.getSceneToken()).toBeNull()
        expect(wxMock.removeStorageSync).toHaveBeenCalledWith('accessToken')
    })
})
