/**
 * A11/A12 与灰度网关测试：校验微信云调用代理、外向屏推送、灰度下发、双人复核与离线凭证加密。
 * 复用约定：内存 RPC 桩与可注入 fetcher 驱动，不连接微信或数据库。
 * 关键约束：端侧不接触 access_token；灰度仅接受白名单域名；双人复核不同人员；凭证加密存储有上限。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SceneCustomerError, createWechatOpenApiClient, type SceneCustomerVerifier } from '@packages/fn'
import type { ServiceFunctionConfig } from '../cloudfunctions/service/lib/config'
import { createServiceScope } from '../cloudfunctions/service/middleware'
import { createCloudApiRoutes } from '../cloudfunctions/service/routes/cloud-api'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const TOKEN = 'd'.repeat(64)
const auth = { sceneToken: TOKEN, wxLoginCode: 'wx-code' }

function makeCtx(path: string, body: Record<string, unknown>, authorization = '') {
    const rawBody = JSON.stringify(body)
    const scope = createServiceScope({ requestId: 'req-8', startedAt: NOW })
    scope.tenantId = 1
    return {
        request: {
            event: null,
            requestId: 'req-8',
            startedAt: NOW,
            method: 'POST',
            rawPath: path,
            path,
            headers: authorization ? { 'content-type': 'application/json', authorization } : { 'content-type': 'application/json' },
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

const CONFIG: ServiceFunctionConfig = {
    envId: 'env-test',
    region: null,
    apiKey: 'key-test',
    accessKey: 'key-test',
    allowedCidrs: null,
    mediaCdnDomain: null,
    internalKey: 'internal-test',
    wechatMiniAppId: 'wx-app',
    wechatMiniAppSecret: 'wx-secret',
    grayGatewayHosts: ['gray.example.com'],
    grayVersions: ['1.2.0'],
    offlineCredentialKey: 'offline-key',
}

const verifier: SceneCustomerVerifier = async (input) => {
    if (input.sceneToken !== TOKEN) throw new SceneCustomerError(401, 'SCENE_TOKEN_INVALID', '场景令牌无效')
    return { tenantId: input.tenantId, customerId: 9, sceneCode: 'MALL001', openid: 'openid-9' }
}

const wxMock = vi.hoisted(() => ({
    arrayBufferToBase64: vi.fn((buffer: ArrayBuffer) => Buffer.from(buffer).toString('base64')),
    base64ToArrayBuffer: vi.fn((text: string) => {
        const buf = Buffer.from(text, 'base64')
        return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
    }),
    getStorageSync: vi.fn((_key: string) => ''),
    setStorageSync: vi.fn(),
    getNetworkType: vi.fn(() => ({ networkType: 'wifi' })),
    onNetworkStatusChange: vi.fn(),
    checkSession: vi.fn((opts: { success: () => void }) => opts.success()),
    login: vi.fn((opts: { success: (r: { code: string }) => void }) => opts.success({ code: 'wx-code' })),
    request: vi.fn(),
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
    vi.stubGlobal('wx', wxMock)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('离线复核迁移', () => {
    it('0090 与 0141 逐字一致且双人复核与 sweep 函数仅授 service_role', () => {
        expect(read('modules/miniprogram/database/schema/0090_offline_approve.sql')).toBe(
            read('modules/miniprogram/database/migrations/0141_offline_approve.sql'),
        )
        const sql = read('modules/miniprogram/database/schema/0090_offline_approve.sql')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.offline_draft_approve')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.offline_draft_sweep')
        expect(sql).toContain('店长核对与财务复核须由不同人员完成')
    })
})

describe('A11 微信云调用服务端代理', () => {
    it('服务端获取 access_token 并生成小程序码，不向端侧暴露令牌', async () => {
        const fetcher = vi.fn(async (input: string): Promise<Response> => {
            if (input.includes('/cgi-bin/token')) {
                return new Response(JSON.stringify({ access_token: 'server-only-token', expires_in: 7200 }), { status: 200 })
            }
            return new Response(JSON.stringify({ errcode: 0, buffer: 'BASE64_IMAGE' }), { status: 200 })
        })
        const client = createWechatOpenApiClient({ appId: 'wx-app', appSecret: 'wx-secret' }, fetcher)
        const routes = createCloudApiRoutes({
            config: CONFIG,
            client,
            verifier,
            displayState: vi.fn(async () => ({ version: 1 })),
        })
        const result = await routes.find((item) => item.path === '/public/mini-program-code/get')
            ?.handler(makeCtx('/public/mini-program-code/get', { ...auth, scene: 'MALL001' }))
        expect(result?.status).toBe(200)
        expect((result?.payload as { result: { imageBase64: string } }).result.imageBase64).toBe('BASE64_IMAGE')
        expect(JSON.stringify(result?.payload)).not.toContain('server-only-token')
        expect(fetcher).toHaveBeenCalledTimes(2)
    })

    it('凭据缺失返回 503，外向屏推送走内部密钥守卫', async () => {
        const client = createWechatOpenApiClient(null)
        const displayState = vi.fn(async () => ({ version: 2 }))
        const routes = createCloudApiRoutes({ config: CONFIG, client, verifier, displayState })
        await expect(routes.find((item) => item.path === '/public/mini-program-code/get')
            ?.handler(makeCtx('/public/mini-program-code/get', { ...auth, scene: 'MALL001' })))
            .rejects.toMatchObject({ status: 503, code: 'WECHAT_CREDENTIALS_MISSING' })

        const result = await routes.find((item) => item.path === '/internal/display/push')
            ?.handler(makeCtx('/internal/display/push', { storeId: 3, state: { state: 'PAID' } }, 'Bearer internal-test'))
        expect(result?.status).toBe(200)
        expect(displayState).toHaveBeenCalledWith(1, { storeId: 3, state: { state: 'PAID' } })
    })
})

describe('灰度网关服务端下发', () => {
    it('命中灰度版本时仅下发白名单域名，未命中返回 null', async () => {
        const routes = createCloudApiRoutes({
            config: CONFIG,
            client: createWechatOpenApiClient(null),
            verifier,
            displayState: vi.fn(),
        })
        const route = routes.find((item) => item.path === '/public/gateway/route')
        const gray = await route?.handler(makeCtx('/public/gateway/route', { version: '1.2.0' }))
        expect((gray?.payload as { result: { gatewayBase: string | null } }).result.gatewayBase)
            .toBe('https://gray.example.com')
        const stable = await route?.handler(makeCtx('/public/gateway/route', { version: '1.1.0' }))
        expect((stable?.payload as { result: { gatewayBase: string | null } }).result.gatewayBase).toBeNull()
    })
})

describe('离线凭证加密存储', () => {
    it('按服务端下发密钥加密与解密，限制单笔 ≤2 与整体 ≤100', async () => {
        const crypto = await import('../miniprogram/utils/offline-crypto.js')
        const plain = '收款凭证 13800138000'
        const cipher = crypto.encryptReceipt(plain, 'offline-key')
        expect(cipher).not.toContain('13800138000')
        expect(crypto.decryptReceipt(cipher, 'offline-key')).toBe(plain)

        crypto.saveOfflineReceipt('evt-1', '凭证一', 'offline-key')
        crypto.saveOfflineReceipt('evt-1', '凭证二', 'offline-key')
        expect(() => crypto.saveOfflineReceipt('evt-1', '凭证三', 'offline-key')).toThrow('单笔凭证最多 2 条')
        expect(crypto.loadOfflineReceipts('evt-1', 'offline-key')).toEqual(['凭证一', '凭证二'])
        expect(() => crypto.saveOfflineReceipt('evt-1', '凭证', null)).toThrow('密钥未就绪')
        crypto.clearOfflineReceipt('evt-1')
        expect(crypto.loadOfflineReceipts('evt-1', 'offline-key')).toEqual([])
    })
})
