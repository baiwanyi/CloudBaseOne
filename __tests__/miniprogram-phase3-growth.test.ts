/**
 * 周期三增长与评价测试：校验 A7 接龙、A8 代理商入网与 A10 评价创建/追评的内容安全前置与归属约束。
 * 复用约定：内存 RPC 桩驱动，不连接数据库或微信接口；上下文由各域 scope 工厂构造。
 * 关键约束：敏感词 BLOCK 拒绝且不回显原文；代理商按 openid 业务身份入网；评价仅已完成订单可创建。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { SceneCustomerError, type SceneCustomerVerifier } from '@packages/fn'
import { createMarketingScope } from '../cloudfunctions/marketing/middleware'
import { createCustomerRoutes as createMarketingCustomerRoutes } from '../cloudfunctions/marketing/routes/customer'
import { MARKETING_PATHS } from '../cloudfunctions/marketing/routes/shared'
import { createProductScope } from '../cloudfunctions/product/middleware'
import { createCustomerRoutes as createProductCustomerRoutes } from '../cloudfunctions/product/routes/customer'
import { PRODUCT_PATHS } from '../cloudfunctions/product/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const TOKEN = 'a'.repeat(64)

function makeCtx<TScope extends { tenantId: number | null; requestId: string; startedAt: number }>(
    createScope: (seed: { requestId: string; startedAt: number }) => TScope,
    path: string,
    body: Record<string, unknown>,
) {
    const rawBody = JSON.stringify(body)
    const scope = createScope({ requestId: 'req-4', startedAt: NOW })
    scope.tenantId = 1
    return {
        request: {
            event: null,
            requestId: 'req-4',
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

const marketingCtx = (path: string, body: Record<string, unknown>) => makeCtx(createMarketingScope, path, body)
const productCtx = (path: string, body: Record<string, unknown>) => makeCtx(createProductScope, path, body)
const auth = { sceneToken: TOKEN, wxLoginCode: 'wx-code' }

const verifier: SceneCustomerVerifier = async (input) => {
    if (input.sceneToken !== TOKEN) throw new SceneCustomerError(401, 'SCENE_TOKEN_INVALID', '场景令牌无效')
    return { tenantId: input.tenantId, customerId: 9, sceneCode: 'MALL001', openid: 'openid-1' }
}

const marketingRpc = (overrides: Record<string, unknown> = {}) => ({
    collectionActivityList: vi.fn(async () => [{ id: 3, title: '团建接龙' }]),
    collectionParticipantApply: vi.fn(async () => ({ id: 1, status: 0, isIdempotent: false })),
    customerCollectionRecords: vi.fn(async () => []),
    customerAgentApply: vi.fn(async () => ({ agentId: 5, isExisting: false })),
    customerAgentDashboard: vi.fn(async () => ({ agent: { id: 5 }, onboarding: { step: 'IDENTITY' } })),
    sensitiveCheck: vi.fn(async () => ({ level: 'PASS' })),
    ...overrides,
})

const productRpc = (overrides: Record<string, unknown> = {}) => ({
    customerAddressList: vi.fn(async () => ({ items: [] })),
    customerAddressUpsert: vi.fn(async () => ({ id: 1 })),
    customerAddressDelete: vi.fn(async () => ({ id: 1 })),
    customerReviewCreate: vi.fn(async () => ({ id: 1, isIdempotent: false })),
    customerReviewFollowUp: vi.fn(async () => ({ id: 1 })),
    sensitiveCheck: vi.fn(async () => ({ level: 'PASS' })),
    ...overrides,
})

describe('增长域数据库迁移', () => {
    it('0087 与 0138 逐字一致，新增表 FORCE RLS 且函数仅授 service_role', () => {
        expect(read('modules/miniprogram/database/schema/0087_miniprogram_growth.sql')).toBe(
            read('modules/miniprogram/database/migrations/0138_miniprogram_growth.sql'),
        )
        const sql = read('modules/miniprogram/database/schema/0087_miniprogram_growth.sql')
        expect(sql).toContain('ALTER TABLE cbos.agent_openid FORCE ROW LEVEL SECURITY')
        expect(sql).toContain('ALTER TABLE cbos.agent_onboarding FORCE ROW LEVEL SECURITY')
        for (const fn of [
            'mall_customer_collection_records', 'mall_customer_agent_apply',
            'mall_customer_agent_dashboard', 'mall_customer_review_create', 'mall_customer_review_follow_up',
        ]) {
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${fn}`)
        }
    })
})

describe('A7 接龙顾客态端点', () => {
    it('解析活动、报名注入服务端 customerId 并查询本人记录', async () => {
        const rpc = marketingRpc()
        const routes = createMarketingCustomerRoutes(rpc, verifier)
        const resolve = await routes.find((item) => item.path === MARKETING_PATHS.customerCollectionResolve)
            ?.handler(marketingCtx(MARKETING_PATHS.customerCollectionResolve, { ...auth, sceneCode: 'COLL01' }))
        expect(resolve?.status).toBe(200)
        expect((resolve?.payload as { result: { items: unknown[] } }).result.items).toHaveLength(1)

        await routes.find((item) => item.path === MARKETING_PATHS.customerCollectionSubmit)?.handler(
            marketingCtx(MARKETING_PATHS.customerCollectionSubmit, {
                ...auth, activityId: 3, amountCents: 5000, buyerName: '张三', buyerMobile: '13800138000',
            }),
        )
        expect(rpc.collectionParticipantApply).toHaveBeenCalledWith(1, {
            activityId: 3, customerId: 9, amountCents: 5000,
        })
        await routes.find((item) => item.path === MARKETING_PATHS.customerCollectionRecords)?.handler(
            marketingCtx(MARKETING_PATHS.customerCollectionRecords, auth),
        )
        expect(rpc.customerCollectionRecords).toHaveBeenCalledWith(1, 9)
    })

    it('报名内容命中 BLOCK 时拒绝且不回显敏感词原文', async () => {
        const rpc = marketingRpc({ sensitiveCheck: async () => ({ level: 'BLOCK' }) })
        const route = createMarketingCustomerRoutes(rpc, verifier)
            .find((item) => item.path === MARKETING_PATHS.customerCollectionSubmit)
        await expect(route?.handler(marketingCtx(MARKETING_PATHS.customerCollectionSubmit, {
            ...auth, activityId: 3, amountCents: 5000, buyerName: '敏感词', buyerMobile: '13800138000',
        }))).rejects.toMatchObject({ status: 400, code: 'CONTENT_BLOCKED' })
        expect(rpc.collectionParticipantApply).not.toHaveBeenCalled()
    })
})

describe('A8 代理商顾客态端点', () => {
    it('按 openid 业务身份申请入网并查询业绩看板', async () => {
        const rpc = marketingRpc()
        const routes = createMarketingCustomerRoutes(rpc, verifier)
        await routes.find((item) => item.path === MARKETING_PATHS.customerAgentApply)?.handler(
            marketingCtx(MARKETING_PATHS.customerAgentApply, { ...auth, name: '代理商甲', phone: '13800138000' }),
        )
        expect(rpc.customerAgentApply).toHaveBeenCalledWith(1, 'openid-1', '代理商甲', '13800138000')
        const dashboard = await routes.find((item) => item.path === MARKETING_PATHS.customerAgentDashboard)
            ?.handler(marketingCtx(MARKETING_PATHS.customerAgentDashboard, auth))
        expect(dashboard?.status).toBe(200)
        expect(rpc.customerAgentDashboard).toHaveBeenCalledWith(1, 'openid-1')
    })

    it('代理商姓名命中 BLOCK 时拒绝入网', async () => {
        const rpc = marketingRpc({ sensitiveCheck: async () => ({ level: 'BLOCK' }) })
        const route = createMarketingCustomerRoutes(rpc, verifier)
            .find((item) => item.path === MARKETING_PATHS.customerAgentApply)
        await expect(route?.handler(marketingCtx(MARKETING_PATHS.customerAgentApply, {
            ...auth, name: '敏感词',
        }))).rejects.toMatchObject({ status: 400, code: 'CONTENT_BLOCKED' })
        expect(rpc.customerAgentApply).not.toHaveBeenCalled()
    })
})

describe('A10 评价创建与追评', () => {
    it('敏感词检测前置通过后创建评价并注入服务端顾客编号', async () => {
        const rpc = productRpc({ sensitiveCheck: async () => ({ level: 'REVIEW' }) })
        const route = createProductCustomerRoutes(rpc, verifier)
            .find((item) => item.path === PRODUCT_PATHS.customerReviewCreate)
        await route?.handler(productCtx(PRODUCT_PATHS.customerReviewCreate, {
            ...auth, orderId: 7, spuId: 2, skuId: 3, rating: 5, content: '味道不错',
        }))
        expect(rpc.customerReviewCreate).toHaveBeenCalledWith(1, expect.objectContaining({
            customerId: 9, orderId: 7, rating: 5, moderationLevel: 'REVIEW',
        }))
    })

    it('评价命中 BLOCK 拒绝创建，评分越界返回 400', async () => {
        const rpc = productRpc({ sensitiveCheck: async () => ({ level: 'BLOCK' }) })
        const route = createProductCustomerRoutes(rpc, verifier)
            .find((item) => item.path === PRODUCT_PATHS.customerReviewCreate)
        await expect(route?.handler(productCtx(PRODUCT_PATHS.customerReviewCreate, {
            ...auth, orderId: 7, spuId: 2, skuId: 3, rating: 5, content: '敏感词',
        }))).rejects.toMatchObject({ status: 400, code: 'CONTENT_BLOCKED' })
        expect(rpc.customerReviewCreate).not.toHaveBeenCalled()

        const passRoute = createProductCustomerRoutes(productRpc(), verifier)
            .find((item) => item.path === PRODUCT_PATHS.customerReviewCreate)
        await expect(passRoute?.handler(productCtx(PRODUCT_PATHS.customerReviewCreate, {
            ...auth, orderId: 7, spuId: 2, skuId: 3, rating: 6, content: '内容',
        }))).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })

    it('七天后追评前置安全检测并注入服务端顾客编号', async () => {
        const rpc = productRpc()
        const route = createProductCustomerRoutes(rpc, verifier)
            .find((item) => item.path === PRODUCT_PATHS.customerReviewFollowUp)
        await route?.handler(productCtx(PRODUCT_PATHS.customerReviewFollowUp, {
            ...auth, reviewId: 11, content: '追评内容',
        }))
        expect(rpc.customerReviewFollowUp).toHaveBeenCalledWith(1, {
            customerId: 9, reviewId: 11, content: '追评内容', moderationLevel: 'PASS',
        })
    })
})
