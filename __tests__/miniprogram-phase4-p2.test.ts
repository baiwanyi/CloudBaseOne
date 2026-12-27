/**
 * P2 增强测试：DAILY_LOGIN 登录积分与收藏/浏览历史端点及端侧页面接入。
 * 复用约定：内存 RPC 桩驱动，不连接数据库；上下文由 createProductScope 构造。
 * 关键约束：活动码由服务端固定 DAILY_LOGIN，幂等领取；收藏与历史按服务端顾客身份归属。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { SceneCustomerError, type SceneCustomerVerifier } from '@packages/fn'
import { createProductScope } from '../cloudfunctions/product/middleware'
import { createCustomerRoutes } from '../cloudfunctions/product/routes/customer'
import { PRODUCT_PATHS } from '../cloudfunctions/product/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const TOKEN = 'a'.repeat(64)
const auth = { sceneToken: TOKEN, wxLoginCode: 'wx-code' }

function makeCtx(path: string, body: Record<string, unknown>) {
    const rawBody = JSON.stringify(body)
    const scope = createProductScope({ requestId: 'req-12', startedAt: NOW })
    scope.tenantId = 1
    return {
        request: {
            event: null, requestId: 'req-12', startedAt: NOW, method: 'POST',
            rawPath: path, path, headers: { 'content-type': 'application/json' },
            query: {}, rawBody, bodyBytes: rawBody.length, bodyDigest: '', clientIp: '1.2.3.4',
        },
        scope,
        params: {},
    }
}

const verifier: SceneCustomerVerifier = async (input) => {
    if (input.sceneToken !== TOKEN) throw new SceneCustomerError(401, 'SCENE_TOKEN_INVALID', '场景令牌无效')
    return { tenantId: input.tenantId, customerId: 9, sceneCode: 'MALL001', openid: 'openid-9' }
}

function discoveryRpc(overrides: Record<string, unknown> = {}) {
    return {
        customerAddressList: vi.fn(), customerAddressUpsert: vi.fn(), customerAddressDelete: vi.fn(),
        customerReviewCreate: vi.fn(), customerReviewFollowUp: vi.fn(), sensitiveCheck: vi.fn(),
        memberConsentUpsert: vi.fn(), memberConsentList: vi.fn(), memberDataExport: vi.fn(),
        memberAnonymize: vi.fn(), stockState: vi.fn(),
        dailyLoginClaim: vi.fn(async () => ({ amount: 100, isIdempotent: false })),
        favoriteToggle: vi.fn(async () => ({ favorited: true })),
        favoriteList: vi.fn(async () => ({ items: [{ refType: 'SPU', refId: 7 }], total: 1 })),
        viewHistoryAdd: vi.fn(async () => ({ refType: 'SPU', refId: 7 })),
        viewHistoryList: vi.fn(async () => [{ refType: 'SPU', refId: 7 }]),
        ...overrides,
    }
}

describe('DAILY_LOGIN 登录积分', () => {
    it('按服务端固定活动码与顾客身份幂等领取', async () => {
        const rpc = discoveryRpc()
        const route = createCustomerRoutes(rpc, verifier)
            .find((item) => item.path === PRODUCT_PATHS.dailyLoginClaim)
        const result = await route?.handler(makeCtx(PRODUCT_PATHS.dailyLoginClaim, auth))
        expect(result?.status).toBe(200)
        expect(rpc.dailyLoginClaim).toHaveBeenCalledWith(1, 9)
        expect(JSON.stringify(result?.payload)).toContain('100')
    })
})

describe('收藏与浏览历史', () => {
    it('收藏切换、收藏列表、浏览记录与查询强制按服务端顾客归属', async () => {
        const rpc = discoveryRpc()
        const routes = createCustomerRoutes(rpc, verifier)
        await routes.find((item) => item.path === PRODUCT_PATHS.favoriteToggle)?.handler(
            makeCtx(PRODUCT_PATHS.favoriteToggle, { ...auth, refType: 'SPU', refId: 7, customerId: 999 }),
        )
        await routes.find((item) => item.path === PRODUCT_PATHS.favoriteList)?.handler(
            makeCtx(PRODUCT_PATHS.favoriteList, { ...auth, pageSize: 20 }),
        )
        await routes.find((item) => item.path === PRODUCT_PATHS.viewHistoryAdd)?.handler(
            makeCtx(PRODUCT_PATHS.viewHistoryAdd, { ...auth, refType: 'SPU', refId: 7 }),
        )
        await routes.find((item) => item.path === PRODUCT_PATHS.viewHistoryList)?.handler(
            makeCtx(PRODUCT_PATHS.viewHistoryList, { ...auth, limit: 20 }),
        )
        expect(rpc.favoriteToggle).toHaveBeenCalledWith(1, { customerId: 9, refType: 'SPU', refId: 7 })
        expect(rpc.favoriteList).toHaveBeenCalledWith(1, { customerId: 9, page: 1, pageSize: 20 })
        expect(rpc.viewHistoryAdd).toHaveBeenCalledWith(1, { customerId: 9, refType: 'SPU', refId: 7 })
        expect(rpc.viewHistoryList).toHaveBeenCalledWith(1, { customerId: 9, limit: 20 })
    })

    it('非法引用类型返回 400，无效令牌返回 401', async () => {
        const routes = createCustomerRoutes(discoveryRpc(), verifier)
        await expect(routes.find((item) => item.path === PRODUCT_PATHS.favoriteToggle)?.handler(
            makeCtx(PRODUCT_PATHS.favoriteToggle, { ...auth, refType: 'INVALID', refId: 7 }),
        )).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(routes.find((item) => item.path === PRODUCT_PATHS.dailyLoginClaim)?.handler(
            makeCtx(PRODUCT_PATHS.dailyLoginClaim, { ...auth, sceneToken: 'b'.repeat(64) }),
        )).rejects.toMatchObject({ status: 401, code: 'SCENE_TOKEN_INVALID' })
    })
})

describe('P2 端侧页面契约', () => {
    it('首页登录提示、详情收藏/浏览与发现页收藏历史已接入', () => {
        const home = read('miniprogram/pages/mall/home/home.js')
        const detail = read('miniprogram/pages/mall/detail/detail.js')
        const review = read('miniprogram/packages/mall/review/index.js')
        const service = read('miniprogram/services/mall/discovery.js')
        expect(home).toContain('claimDailyLogin')
        expect(home).toContain('今日已领 +')
        expect(detail).toContain('addViewHistory')
        expect(detail).toContain('toggleFavorite')
        expect(review).toContain('fetchFavorites')
        expect(review).toContain('fetchViewHistory')
        expect(service).toContain('/product/public/mall/daily-login/claim')
        expect(service).toContain('/product/public/mall/favorite/toggle')
    })
})
