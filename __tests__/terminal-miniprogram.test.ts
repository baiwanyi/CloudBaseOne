/**
 * 小程序实体终端与业务端点测试：校验会话鉴权打印/离线端点与小程序工程结构。
 * 复用约定：SQL 与路由静态断言、源码安全扫描，不连接数据库或真机。
 * 关键约束：端侧不硬编码任何内部密钥；打印成功/失败均回执；离线补录按 client_event_id 幂等。
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { TerminalRpc } from '../cloudfunctions/terminal/lib/rpc'
import { buildRoutes } from '../cloudfunctions/terminal/routes'
import { TERMINAL_PATHS } from '../cloudfunctions/terminal/routes/shared'
import { OfflineEndpoint, TerminalEndpoint } from '../cloudfunctions/terminal/terminal.contracts'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('终端会话鉴权端点', () => {
    it('业务打印与离线补录端点契约一致，终端总路由 12 条', () => {
        expect(TerminalEndpoint.BUSINESS_PRINT_PENDING).toBe(`/terminal${TERMINAL_PATHS.businessPrintPending}`)
        expect(TerminalEndpoint.BUSINESS_PRINT_REPORT).toBe(`/terminal${TERMINAL_PATHS.businessPrintReport}`)
        expect(OfflineEndpoint.SUBMIT).toBe('/service/business/offline/submit')
        expect(OfflineEndpoint.LIST).toBe('/service/business/offline/list')
        expect(OfflineEndpoint.TAKEOUT_RECONCILE).toBe('/service/admin/takeout/reconcile')
        const routes = buildRoutes({} as TerminalRpc)
        expect(routes).toHaveLength(12)
        for (const path of Object.values(TERMINAL_PATHS)) {
            expect(routes.find((item) => item.path === path)?.guards?.length).toBe(5)
        }
    })

    it('离线补录路由调用 client_event_id 幂等函数并采用会话守卫', () => {
        const source = read('cloudfunctions/service/routes/offline.ts')
        expect(source).toContain("'/business/offline/submit'")
        expect(source).toContain("'/business/offline/list'")
        expect(source).toContain("write('offline_draft_submit'")
        expect(source).toContain("call('offline_draft_list'")
        expect(source).toContain('writeGuards()')
        expect(source).toContain('readGuards()')
        expect(read('cloudfunctions/service/lib/route-path.ts')).toContain("'/business'")
    })
})

describe('小程序实体终端工程', () => {
    it('工程配置与打印/离线页面齐备', () => {
        for (const file of [
            'miniprogram/project.config.json',
            'miniprogram/app.json',
            'miniprogram/app.js',
            'miniprogram/utils/request.js',
            'miniprogram/utils/printer.js',
            'miniprogram/pages/print/print.js',
            'miniprogram/pages/print/print.wxml',
            'miniprogram/pages/offline/offline.js',
            'miniprogram/pages/offline/offline.wxml',
        ]) {
            expect(existsSync(resolve(process.cwd(), file))).toBe(true)
        }
        expect(read('miniprogram/utils/printer.js')).toContain('wx.createTCPSocket')
        expect(read('miniprogram/utils/printer.js')).toContain('wx.writeBLECharacteristicValue')
        expect(read('miniprogram/utils/printer.js')).toContain('BLE_CHUNK_SIZE = 20')
        expect(read('miniprogram/services/terminal/index.js')).toContain('/terminal/business/print/report')
        expect(read('miniprogram/services/terminal/index.js')).toContain('/service/business/offline/submit')
        expect(read('miniprogram/pages/offline/offline.js')).toContain("from '../../services/terminal'")
    })

    it('端侧不硬编码任何内部密钥', () => {
        const files = [
            'miniprogram/app.js',
            'miniprogram/utils/request.js',
            'miniprogram/utils/printer.js',
            'miniprogram/pages/print/print.js',
            'miniprogram/pages/offline/offline.js',
        ]
        for (const file of files) {
            const source = read(file)
            expect(source).not.toMatch(/INTERNAL_KEY|_SECRET|apiKey/i)
        }
        expect(read('miniprogram/utils/request.js')).toContain("wx.getStorageSync('accessToken')")
    })

    it('小程序商城页面与公开端点契约齐备且端侧不保存内部密钥', () => {
        const app = read('miniprogram/app.json')
        for (const page of ['pages/mall/home/home', 'pages/mall/detail/detail', 'pages/mall/checkout/checkout']) {
            expect(app).toContain(page)
            expect(existsSync(resolve(process.cwd(), `miniprogram/${page}.js`))).toBe(true)
            expect(existsSync(resolve(process.cwd(), `miniprogram/${page}.wxml`))).toBe(true)
        }
        const request = read('miniprogram/utils/request.js')
        expect(request).toContain('export function postPublic')
        expect(request).toContain('TIMEOUTS = { read: 5000')
        const mallService = read('miniprogram/services/mall/index.js')
        const sceneService = read('miniprogram/services/scene/index.js')
        expect(sceneService).toContain('/scene/public/code/resolve')
        expect(mallService).toContain('/product/public/mall/home')
        expect(mallService).toContain('/product/public/mall/detail')
        expect(mallService).toContain('/order/public/mall/checkout')
        expect(mallService).toContain('/order/public/mall/order/create')
        expect(read('miniprogram/services/precache/index.js')).toContain('/product/public/mall/category')
        const home = read('miniprogram/pages/mall/home/home.js')
        expect(home).toContain("from '../../../services/mall'")
        expect(home).toContain("from '../../../services/scene'")
        expect(read('miniprogram/pages/mall/detail/detail.js')).toContain("from '../../../services/mall'")
        expect(read('miniprogram/pages/mall/checkout/checkout.js')).toContain("from '../../../services/mall'")
        expect(existsSync(resolve(process.cwd(), 'miniprogram/packages/mall/category/index.js'))).toBe(true)
        for (const file of [
            'miniprogram/pages/mall/home/home.js',
            'miniprogram/pages/mall/detail/detail.js',
            'miniprogram/pages/mall/checkout/checkout.js',
            'miniprogram/packages/mall/category/index.js',
        ]) {
            const source = read(file)
            expect(source).not.toMatch(/INTERNAL_KEY|_SECRET|apiKey/i)
            expect(source).not.toContain('postPublic(')
        }
    })

    it('外卖日终对账模板与运维 Runbook 齐备', () => {
        const sql = read('modules/miniprogram/terminal/database/schema/0083_takeout_reconcile.sql')
        expect(sql).toBe(read('modules/miniprogram/terminal/database/migrations/0134_takeout_reconcile.sql'))
        expect(sql).toContain('public.takeout_reconcile(p_tenant_id bigint, p_date text)')
        expect(sql).toContain("'diffCents', agg.imported_cents - agg.paid_cents")
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.takeout_reconcile(bigint, text) FROM PUBLIC;')
        const service = read('cloudfunctions/service/routes/offline.ts')
        expect(service).toContain("'/admin/takeout/reconcile'")
        expect(service).toContain("call('takeout_reconcile'")
        const runbook = read('docs/runbook.md')
        expect(runbook).toContain('# 商户平台运维 Runbook')
        expect(runbook).toContain('/jobs/internal/run')
        expect(runbook).toContain('## 6. 灾备演练')
        expect(runbook).toContain('## 7. 性能基线')
    })
})
