/**
 * D1/D2 开发任务测试：打印机门店前缀下发与订阅消息三态回传。
 * 复用约定：内存 RPC 桩与 wx mock 驱动，不连接数据库或微信接口。
 * 关键约束：allowedPrefixes 来自门店 printer_config；accept/reject/ban 三态留痕且 ban 后不再提示。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SceneCustomerError, type RpcCaller, type SceneCustomerVerifier } from '@packages/fn'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { createServiceScope } from '../cloudfunctions/service/middleware'
import { createNotifySubscribeRoutes } from '../cloudfunctions/service/routes/notify-subscribe'
import { createTerminalScope } from '../cloudfunctions/terminal/middleware'
import { createPrintRoutes } from '../cloudfunctions/terminal/routes/print'
import { TERMINAL_PATHS } from '../cloudfunctions/terminal/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const TOKEN = 'e'.repeat(64)
const auth = { sceneToken: TOKEN, wxLoginCode: 'wx-code' }

function makeCtx<TScope extends { tenantId: number | null; requestId: string; startedAt: number }>(
    factory: (seed: { requestId: string; startedAt: number }) => TScope,
    path: string,
    body: Record<string, unknown>,
): RouteContext<TScope> {
    const rawBody = JSON.stringify(body)
    const scope = factory({ requestId: 'req-11', startedAt: NOW })
    scope.tenantId = 1
    return {
        request: {
            event: null, requestId: 'req-11', startedAt: NOW, method: 'POST',
            rawPath: path, path, headers: { 'content-type': 'application/json' },
            query: {}, rawBody, bodyBytes: rawBody.length, bodyDigest: '', clientIp: '1.2.3.4',
        },
        scope,
        params: {},
    }
}

const wxMock = vi.hoisted(() => ({
    getStorageSync: vi.fn((_key: string) => ''),
    setStorageSync: vi.fn(),
    requestSubscribeMessage: vi.fn(),
}))

beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    wxMock.getStorageSync.mockReturnValue('')
    vi.stubGlobal('wx', wxMock)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('D1 门店打印机前缀下发', () => {
    it('0092/0143 逐字一致且函数仅授 service_role', () => {
        expect(read('modules/miniprogram/terminal/database/schema/0092_printer_store_scope.sql')).toBe(
            read('modules/miniprogram/terminal/database/migrations/0143_printer_store_scope.sql'),
        )
        const sql = read('modules/miniprogram/terminal/database/schema/0092_printer_store_scope.sql')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.print_task_pending_with_scope')
        expect(sql).toContain('printerStoreId')
    })

    it('业务待打端点按门店配置下发 allowedPrefixes', async () => {
        const taskPendingWithScope = vi.fn(async () => ({
            items: [{ id: 1, printType: 'RECEIPT', deviceKey: '192.168.1.50:9100', allowedPrefixes: ['192.168.1.'] }],
        }))
        const rpc = {
            printerList: vi.fn(), printerUpsert: vi.fn(), templateList: vi.fn(), templateUpsert: vi.fn(),
            taskCreate: vi.fn(), taskPending: vi.fn(), taskPendingWithScope,
            taskReport: vi.fn(), taskReprint: vi.fn(),
        }
        const route = createPrintRoutes(rpc)
            .find((item) => item.path === TERMINAL_PATHS.businessPrintPending)
        const result = await route?.handler(makeCtx(createTerminalScope, TERMINAL_PATHS.businessPrintPending, { limit: 20 }))
        expect(result?.status).toBe(200)
        expect(taskPendingWithScope).toHaveBeenCalledWith(1, 20)
        expect(JSON.stringify(result?.payload)).toContain('192.168.1.')
    })
})

describe('D2 订阅消息三态留痕', () => {
    it('0093/0144 逐字一致、表 FORCE RLS 且函数仅授 service_role', () => {
        expect(read('modules/miniprogram/database/schema/0093_subscribe_consent.sql')).toBe(
            read('modules/miniprogram/database/migrations/0144_subscribe_consent.sql'),
        )
        const sql = read('modules/miniprogram/database/schema/0093_subscribe_consent.sql')
        expect(sql).toContain('ALTER TABLE cbos.mini_subscribe_consent FORCE ROW LEVEL SECURITY')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.mini_subscribe_consent_upsert')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.mini_subscribe_templates')
    })

    it('模板白名单公开读取，三态按服务端顾客身份留痕', async () => {
        const templates = vi.fn(async () => [{ templateKey: 'order_paid', providerTemplateId: 'TPL_1', title: '支付通知' }])
        const upsert = vi.fn(async (_args?: Record<string, unknown>) => ({ id: 1, status: 'accept' }))
        const callRpc: RpcCaller = vi.fn(async (fn: string, args?: Record<string, unknown>) =>
            fn === 'mini_subscribe_templates' ? templates() : upsert(args))
        const verifier: SceneCustomerVerifier = async (input) => {
            if (input.sceneToken !== TOKEN) throw new SceneCustomerError(401, 'SCENE_TOKEN_INVALID', '场景令牌无效')
            return { tenantId: input.tenantId, customerId: 9, sceneCode: 'MALL001', openid: 'openid-9' }
        }
        const routes = createNotifySubscribeRoutes(callRpc, verifier)
        const list = await routes.find((item) => item.path === '/public/notify/templates')
            ?.handler(makeCtx(createServiceScope, '/public/notify/templates', {}))
        expect(list?.status).toBe(200)
        expect(callRpc).toHaveBeenCalledWith('mini_subscribe_templates', { p_tenant_id: 1 })

        const record = await routes.find((item) => item.path === '/public/notify/subscribe-record')
            ?.handler(makeCtx(createServiceScope, '/public/notify/subscribe-record', {
                ...auth, templateId: 'order_paid', status: 'accept',
            }))
        expect(record?.status).toBe(200)
        expect(upsert).toHaveBeenCalledWith({
            p_tenant_id: 1, p_customer_id: 9, p_template_id: 'order_paid', p_status: 'accept',
        })
    })

    it('非法状态 400、无效令牌 401、ban 态端侧不再提示', async () => {
        const routes = createNotifySubscribeRoutes(vi.fn(async () => ({})), async (input) => {
            if (input.sceneToken !== TOKEN) throw new SceneCustomerError(401, 'SCENE_TOKEN_INVALID', '场景令牌无效')
            return { tenantId: 1, customerId: 9, sceneCode: 'MALL001', openid: 'openid-9' }
        })
        const recordRoute = routes.find((item) => item.path === '/public/notify/subscribe-record')
        await expect(recordRoute?.handler(makeCtx(createServiceScope, '/public/notify/subscribe-record', {
            ...auth, templateId: 'order_paid', status: 'unknown',
        }))).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(recordRoute?.handler(makeCtx(createServiceScope, '/public/notify/subscribe-record', {
            ...auth, sceneToken: 'f'.repeat(64), templateId: 'order_paid', status: 'ban',
        }))).rejects.toMatchObject({ status: 401, code: 'SCENE_TOKEN_INVALID' })

        expect(read('miniprogram/utils/subscribe.js')).toContain('subscribeBannedTemplates')
        expect(read('miniprogram/utils/subscribe.js')).toContain('ban')
        expect(read('miniprogram/utils/subscribe.js')).toContain('recordSubscribeConsent')
    })
})
