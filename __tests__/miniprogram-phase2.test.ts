/**
 * 小程序周期二测试：校验 A1 身份/场景令牌、A9 预拉取、A10 AST 白名单与端侧工程底座契约。
 * 复用约定：内存 RPC 桩与静态源码断言驱动，不连接数据库或微信真实接口。
 * 关键约束：端侧零密钥、不传 tenant_id；scene_token 绑 openid；预缓存禁缓价格库存；打印不输出手机号。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MiniprogramContentRpc } from '../cloudfunctions/content/lib/miniprogram-content-rpc'
import type { SceneFunctionConfig } from '../cloudfunctions/scene/lib/config'
import type { ScenePrefetchBundle, SceneRpc } from '../cloudfunctions/scene/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { compileMarkdownAst } from '../cloudfunctions/content/lib/ast'
import { createContentScope } from '../cloudfunctions/content/middleware'
import { createMiniprogramContentRoutes } from '../cloudfunctions/content/routes/miniprogram'
import { createScenePrefetchCache } from '../cloudfunctions/scene/lib/prefetch-cache'
import { exchangeWxLoginCode, WechatLoginError } from '../cloudfunctions/scene/lib/wechat-login'
import { createSceneScope, type SceneScope } from '../cloudfunctions/scene/middleware'
import { createPublicRoutes } from '../cloudfunctions/scene/routes/public'
import { SCENE_PATHS } from '../cloudfunctions/scene/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const TOKEN = 'a'.repeat(64)
const LOGIN_FETCHER = async (): Promise<Response> =>
    new Response(JSON.stringify({ openid: 'openid-1' }), { status: 200 })
const CONFIG: SceneFunctionConfig = {
    envId: 'env-test',
    region: null,
    apiKey: 'key-test',
    accessKey: 'key-test',
    allowedCidrs: null,
    wechatMiniAppId: 'wx-test-appid',
    wechatMiniAppSecret: 'wx-test-secret',
}

function makeSceneCtx(path: string, body: Record<string, unknown>): RouteContext<SceneScope> {
    const rawBody = JSON.stringify(body)
    const scope = createSceneScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    return {
        request: {
            event: null,
            requestId: 'req-1',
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

function makeContentCtx(path: string, body: Record<string, unknown>): RouteContext<ReturnType<typeof createContentScope>> {
    const rawBody = JSON.stringify(body)
    const scope = createContentScope({ requestId: 'req-2', startedAt: NOW })
    scope.tenantId = 1
    return {
        request: {
            event: null,
            requestId: 'req-2',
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

const BUNDLE: ScenePrefetchBundle = {
    version: 'v1',
    categories: [{ id: 1, name: '饮品' }],
    products: { items: [] },
    scene: { code: 'MALL001', codeType: 'MALL', storeId: null, bizId: null },
    cartCount: 0,
    userInfo: null,
    notifications: [],
    configs: [],
    banners: [],
}

function makeRpc(overrides: Partial<SceneRpc> = {}): SceneRpc {
    return {
        sceneProductList: async () => [],
        sceneProductUpsert: async () => ({ id: 1 }),
        sceneProductDelete: async () => ({ id: 1 }),
        publicProducts: async () => [],
        publicResolve: async () => null,
        publicCodeResolve: async () => ({
            code: 'MALL001', codeType: 'MALL', tenantId: 1, storeId: null, bizId: null,
        }),
        identityResolve: async () => ({
            item: { code: 'MALL001', codeType: 'MALL', tenantId: 1, storeId: null, bizId: null },
            customerId: 9,
            sceneToken: TOKEN,
            expiresAt: '2026-12-27T12:05:00Z',
        }),
        tokenVerify: async (_tenantId, sceneToken) =>
            sceneToken === TOKEN
                ? {
                    customerId: 9,
                    sceneCode: 'MALL001',
                    openid: 'openid-1',
                    expiresAt: '2026-12-27T12:05:00Z',
                }
                : null,
        prefetchBundle: async () => BUNDLE,
        ...overrides,
    }
}

describe('小程序数据库迁移与静态契约', () => {
    it('0085 与 0136 逐字一致，scene_token 受 FORCE RLS 且函数仅授 service_role', () => {
        expect(read('modules/miniprogram/database/schema/0085_miniprogram_platform.sql')).toBe(
            read('modules/miniprogram/database/migrations/0136_miniprogram_platform.sql'),
        )
        const sql = read('modules/miniprogram/database/schema/0085_miniprogram_platform.sql')
        expect(sql).toContain('CREATE TABLE IF NOT EXISTS cbos.scene_token')
        expect(sql).toContain('ALTER TABLE cbos.scene_token FORCE ROW LEVEL SECURITY')
        for (const fn of ['scene_customer_identity', 'scene_token_verify', 'mall_prefetch_bundle', 'miniprogram_content_source']) {
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${fn}`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${fn}`)
        }
    })

    it('小程序工程配置移除 style v2、禁索引、锁定 TDesign 并声明隐私与分包', () => {
        const app = JSON.parse(read('miniprogram/app.json')) as Record<string, unknown>
        expect(app['style']).toBeUndefined()
        expect(app['resizable']).toBe(true)
        expect(app['__usePrivacyCheck__']).toBe(true)
        expect(app['lazyCodeLoading']).toBe('requiredComponents')
        expect(app['requiredPrivateInfos']).toContain('getPhoneNumber')
        expect(JSON.stringify(app['subpackages'])).toContain('packages/mall')
        expect(JSON.stringify(app['usingComponents'])).toContain('tdesign-miniprogram/toast/toast')
        expect(read('miniprogram/sitemap.json')).toContain('"disallow"')
        expect(read('miniprogram/app.wxss')).not.toContain('button {')
        const pkg = JSON.parse(read('miniprogram/package.json')) as { dependencies: Record<string, string> }
        expect(pkg.dependencies['tdesign-miniprogram']).toBe('1.9.5')
        const project = JSON.parse(read('miniprogram/project.config.json')) as { setting: Record<string, unknown> }
        expect(project.setting['packNpmManually']).toBe(true)
        expect(project.setting['urlCheck']).toBe(true)
    })

    it('端侧零密钥、不硬编码网关、打印不输出明文手机号', () => {
        expect(read('miniprogram/app.js')).not.toContain('tcloudbase.com')
        expect(read('miniprogram/utils/request.js')).not.toMatch(/INTERNAL_KEY|_SECRET|apiKey/i)
        expect(read('miniprogram/utils/request.js')).toContain('ALLOWED_GATEWAY_HOSTS')
        expect(read('miniprogram/utils/precache.js')).toContain('STATIC_DOMAINS')
        expect(read('miniprogram/pages/print/print.js')).not.toContain('receiverPhone')
    })
})

describe('A1 微信登录与身份推导', () => {
    it('jscode2session 成功返回 openid 与 unionid', async () => {
        const fetcher = async (): Promise<Response> =>
            new Response(JSON.stringify({ openid: 'openid-1', unionid: 'union-1' }), { status: 200 })
        const result = await exchangeWxLoginCode('code-1', { appId: 'wx-a', appSecret: 'wx-s' }, fetcher)
        expect(result).toEqual({ openid: 'openid-1', unionid: 'union-1' })
    })

    it('微信返回 errcode 或空 openid 时抛明确业务错误，不构造匿名身份', async () => {
        const invalid = async (): Promise<Response> => new Response(JSON.stringify({ errcode: 40029 }), { status: 200 })
        await expect(
            exchangeWxLoginCode('bad-code', { appId: 'wx-a', appSecret: 'wx-s' }, invalid),
        ).rejects.toMatchObject({ code: 'WECHAT_LOGIN_INVALID', status: 401 })

        const empty = async (): Promise<Response> => new Response(JSON.stringify({ errcode: 0 }), { status: 200 })
        await expect(
            exchangeWxLoginCode('code-1', { appId: 'wx-a', appSecret: 'wx-s' }, empty),
        ).rejects.toBeInstanceOf(WechatLoginError)
    })

    it('带 wxLoginCode 解析场景码时签发 sceneToken 与 customerId', async () => {
        const routes = createPublicRoutes(makeRpc(), CONFIG, createScenePrefetchCache(), LOGIN_FETCHER)
        const route = routes.find((item) => item.path === SCENE_PATHS.publicCodeResolve)
        expect(route).toBeDefined()
        const result = await route?.handler(makeSceneCtx(SCENE_PATHS.publicCodeResolve, {
            code: 'MALL001',
            wxLoginCode: 'wx-code-1',
        }))
        expect(result?.status).toBe(200)
        const payload = result?.payload as { result: { sceneToken: string; customerId: number } }
        expect(payload.result.sceneToken).toBe(TOKEN)
        expect(payload.result.customerId).toBe(9)
    })

    it('微信凭据未配置时明确返回 503，不回显密钥', async () => {
        const routes = createPublicRoutes(makeRpc(), { ...CONFIG, wechatMiniAppId: null, wechatMiniAppSecret: null })
        const route = routes.find((item) => item.path === SCENE_PATHS.publicCodeResolve)
        await expect(route?.handler(makeSceneCtx(SCENE_PATHS.publicCodeResolve, {
            code: 'MALL001',
            wxLoginCode: 'wx-code-1',
        }))).rejects.toMatchObject({ status: 503, code: 'WECHAT_CREDENTIALS_MISSING' })
    })
})

describe('A9 启动预拉取', () => {
    it('匿名调用返回 8 模块零值/空数组且不调微信登录', async () => {
        const routes = createPublicRoutes(makeRpc(), CONFIG, createScenePrefetchCache())
        const route = routes.find((item) => item.path === SCENE_PATHS.publicPrefetch)
        const result = await route?.handler(makeSceneCtx(SCENE_PATHS.publicPrefetch, {
            sceneCode: 'MALL001',
            modules: ['categories', 'products', 'scene', 'cartCount', 'userInfo', 'notifications', 'configs', 'banners'],
        }))
        expect(result?.status).toBe(200)
        const payload = result?.payload as { result: Record<string, unknown> }
        expect(payload.result['cartCount']).toBe(0)
        expect(payload.result['userInfo']).toBeNull()
        expect(payload.result['notifications']).toEqual([])
        expect(payload.result['sceneToken']).toBeNull()
    })

    it('sceneToken 无绑定登录态或无效时返回 401，模块数超过 8 返回 400', async () => {
        const routes = createPublicRoutes(makeRpc(), CONFIG, createScenePrefetchCache(), LOGIN_FETCHER)
        const route = routes.find((item) => item.path === SCENE_PATHS.publicPrefetch)
        await expect(route?.handler(makeSceneCtx(SCENE_PATHS.publicPrefetch, { sceneToken: TOKEN })))
            .rejects.toMatchObject({ status: 401, code: 'SCENE_TOKEN_INVALID' })

        await expect(route?.handler(makeSceneCtx(SCENE_PATHS.publicPrefetch, {
            sceneToken: 'b'.repeat(64),
            wxLoginCode: 'wx-code-1',
        }))).rejects.toMatchObject({ status: 401, code: 'SCENE_TOKEN_INVALID' })

        await expect(route?.handler(makeSceneCtx(SCENE_PATHS.publicPrefetch, {
            modules: ['categories', 'products', 'scene', 'cartCount', 'userInfo', 'notifications', 'configs', 'banners', 'categories'],
        }))).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })

    it('有效 sceneToken 经缓存复用聚合快照并回传令牌', async () => {
        let bundleCalls = 0
        const rpc = makeRpc({
            prefetchBundle: async () => {
                bundleCalls++
                return BUNDLE
            },
        })
        const routes = createPublicRoutes(rpc, CONFIG, createScenePrefetchCache(), LOGIN_FETCHER)
        const route = routes.find((item) => item.path === SCENE_PATHS.publicPrefetch)
        const ctx = makeSceneCtx(SCENE_PATHS.publicPrefetch, {
            sceneToken: TOKEN,
            wxLoginCode: 'wx-code-1',
            sceneCode: 'MALL001',
            modules: ['categories'],
        })
        const first = await route?.handler(ctx)
        const second = await route?.handler(ctx)
        expect(first?.status).toBe(200)
        expect(second?.status).toBe(200)
        expect(bundleCalls).toBe(1)
        expect((first?.payload as { result: { sceneToken: string } }).result.sceneToken).toBe(TOKEN)
    })
})

describe('A10 静态内容 AST 白名单', () => {
    it('仅编译白名单节点，剥离 HTML 与脚本并丢弃非云存储外链', () => {
        const nodes = compileMarkdownAst([
            '## 售后说明',
            '支持七天内申请退款',
            '<script>alert(1)</script>注入文本',
            '![图片](https://cdn.example.com/a.png)',
            `![合法图](https://demo.tcloudbase.com/a.png)`,
            '[外部](https://evil.example.com)',
            '[合法](https://demo.tcloudbase.com/page)',
            '- 退货退款',
        ].join('\n'))
        expect(nodes.map((node) => node.type)).toEqual(['h2', 'p', 'p', 'img', 'a', 'li'])
        expect(nodes.some((node) => node.text?.includes('<script>'))).toBe(false)
        expect(nodes.find((node) => node.type === 'img')?.src).toBe('https://demo.tcloudbase.com/a.png')
        expect(nodes.find((node) => node.type === 'a')?.href).toBe('https://demo.tcloudbase.com/page')
    })

    it('售后模板与静态页公开端点返回 AST，缺失时 404', async () => {
        const rpc: MiniprogramContentRpc = {
            source: async (_tenantId, kind, key) =>
                kind === 'aftersale_template' && key === '7'
                    ? { postId: 1, title: '退款说明', content: '## 规则\n七天内可退款', version: 'v1' }
                    : null,
        }
        const routes = createMiniprogramContentRoutes(rpc)
        const templateRoute = routes.find((item) => item.path === '/public/aftersale-template/get')
        const pageRoute = routes.find((item) => item.path === '/public/page/get')
        const ok = await templateRoute?.handler(makeContentCtx('/public/aftersale-template/get', { spuId: 7 }))
        expect(ok?.status).toBe(200)
        expect((ok?.payload as { result: { nodes: Array<{ type: string }> } }).result.nodes[0]?.type).toBe('h2')
        await expect(pageRoute?.handler(makeContentCtx('/public/page/get', { pageKey: 'privacy' })))
            .rejects.toMatchObject({ status: 404, code: 'CONTENT_NOT_FOUND' })
        await expect(templateRoute?.handler(makeContentCtx('/public/aftersale-template/get', { spuId: 0 })))
            .rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })
})
