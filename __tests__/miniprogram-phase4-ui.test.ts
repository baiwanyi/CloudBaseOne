/**
 * 周期四端侧测试：校验收银台三档自适应与 1-Tap 流、离线降级 9 项能力与打印协议约束。
 * 复用约定：静态契约断言 + wx mock 驱动 printer.js 行为，不连接真机或数据库。
 * 关键约束：TCP 仅局域内网段且每票 ESC @ 重置，BLE 20 字节分包按序写入；端侧零密钥。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const socketMock = vi.hoisted(() => ({
    onConnect: vi.fn(),
    onError: vi.fn(),
    write: vi.fn(),
    close: vi.fn(),
    connect: vi.fn(),
}))

const wxMock = vi.hoisted(() => ({
    createTCPSocket: vi.fn(() => socketMock),
    writeBLECharacteristicValue: vi.fn((opts: { success: () => void }) => opts.success()),
    closeBLEConnection: vi.fn((opts: { success?: () => void }) => opts.success?.()),
    createBLEConnection: vi.fn((opts: { success: () => void }) => opts.success()),
}))

beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    socketMock.onConnect.mockImplementation((cb: () => void) => cb())
    socketMock.write.mockImplementation((_buffer: ArrayBuffer, cb: (err?: { errMsg: string }) => void) => cb())
    vi.stubGlobal('wx', wxMock)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

const TERMINAL_PAGES = [
    'packages/terminal/cashier/index',
    'packages/terminal/tables/index',
    'packages/terminal/barcode/index',
]

describe('周期四终端分包结构契约', () => {
    it('app.json 注册终端 3 页且页面文件齐备', () => {
        const app = JSON.parse(read('miniprogram/app.json')) as { subpackages: Array<{ root: string; pages: string[] }> }
        const registered = app.subpackages.flatMap((pkg) => pkg.pages.map((page) => `${pkg.root}/${page}`))
        for (const page of TERMINAL_PAGES) {
            expect(registered).toContain(page)
            expect(read(`miniprogram/${page}.js`).length).toBeGreaterThan(0)
            expect(read(`miniprogram/${page}.wxml`).length).toBeGreaterThan(0)
            expect(read(`miniprogram/${page}.json`).length).toBeGreaterThan(0)
        }
    })

    it('终端页面仅经 services 访问接口，端侧零密钥', () => {
        for (const file of [...TERMINAL_PAGES, 'pages/print/print', 'pages/offline/offline']) {
            const source = read(`miniprogram/${file}.js`)
            expect(source).not.toContain('postPublic(')
            expect(source).not.toMatch(/post\(['"]/)
            expect(source).not.toMatch(/INTERNAL_KEY|_SECRET|apiKey/i)
            expect(source).not.toMatch(/tenant_id|customer_id/)
        }
    })

    it('收银台按 §12.8 实现三档断点、1-Tap 加购与店主二次授权', () => {
        const js = read('miniprogram/packages/terminal/cashier/index.js')
        const wxss = read('miniprogram/packages/terminal/cashier/index.wxss')
        const wxml = read('miniprogram/packages/terminal/cashier/index.wxml')
        expect(js).toContain('handleTapProduct')
        expect(js).toContain('handleScan')
        expect(js).toContain('requestPosAuthorization')
        expect(js).toContain('handleResponsiveResize')
        expect(wxml).toContain('t-dialog')
        expect(wxml).toContain('checkout-bar')
        for (const minWidth of ['768px', '992px', '1200px']) {
            expect(wxss).toContain(`min-width: ${minWidth}`)
        }
        for (const token of ['--td-bg-color-container', '--td-radius-extraLarge']) {
            expect(wxss).toContain(token)
        }
        expect(read('miniprogram/style/theme.wxss')).toContain('--td-font-headline-small')
    })

    it('离线降级覆盖 9 项能力与异常三态', () => {
        const js = read('miniprogram/pages/offline/offline.js')
        const wxml = read('miniprogram/pages/offline/offline.wxml')
        expect(js).toContain('FAIL_THRESHOLD = 3')
        expect(js).toContain('MAX_SNAPSHOT = 500')
        expect(js).toContain('MAX_DRAFTS = 50')
        expect(js).toContain('offlineHealth')
        expect(js).toContain('offlineSyncDraft')
        expect(js).toContain('syncPush')
        expect(js).toContain('handleLocalPrint')
        expect(js).toContain('tenantPayCode')
        expect(js).toContain('PRICE_MISMATCH')
        expect(js).toContain('STOCK_CONFLICT')
        expect(wxml).toContain('t-notice-bar')
    })

    it('打印页仅执行 RECEIPT/CUP_LABEL 且不含明文手机号', () => {
        const js = read('miniprogram/pages/print/print.js')
        expect(js).toContain("task.printType === 'RECEIPT'")
        expect(js).toContain("task.printType === 'CUP_LABEL'")
        expect(js).toContain('reprintTask')
        expect(js).not.toContain('receiverPhone')
    })
})

describe('打印协议行为', () => {
    it('TCP 仅允许局域内网段且每票前置 ESC @ 初始化', async () => {
        const printer = await import('../miniprogram/utils/printer.js')
        await expect(printer.writeTcp9100('8.8.8.8', 9100, '小票\n')).rejects.toThrow('局域内网段')
        expect(socketMock.connect).not.toHaveBeenCalled()

        await printer.writeTcp9100('192.168.1.50', 9100, '小票\n')
        expect(socketMock.connect).toHaveBeenCalledWith({ address: '192.168.1.50', port: 9100 })
        const written = new Uint8Array(socketMock.write.mock.calls[0][0])
        expect(Array.from(written.slice(0, 2))).toEqual([0x1b, 0x40])
        expect(written.length).toBeGreaterThan(2)
    })

    it('TCP 写入失败按退避重试 3 次', async () => {
        socketMock.write.mockImplementation((_buffer: ArrayBuffer, cb: (err?: { errMsg: string }) => void) => {
            cb({ errMsg: 'TCP 写入失败' })
        })
        const printer = await import('../miniprogram/utils/printer.js')
        await expect(printer.writeTcp9100('10.0.0.5', 9100, '小票')).rejects.toThrow('TCP 写入失败')
        expect(socketMock.connect).toHaveBeenCalledTimes(3)
    })

    it('BLE 按 20 字节分包按序串行写入', async () => {
        const printer = await import('../miniprogram/utils/printer.js')
        await printer.writeBleChunks('dev-1', 'svc-1', 'char-1', '杯贴内容'.repeat(15))
        const calls = wxMock.writeBLECharacteristicValue.mock.calls
        expect(calls.length).toBeGreaterThan(1)
        for (const call of calls) {
            expect(call[0].value.byteLength).toBeLessThanOrEqual(20)
        }
    })
})
