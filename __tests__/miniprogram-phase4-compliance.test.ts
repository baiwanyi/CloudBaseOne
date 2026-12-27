/**
 * 合规阻断项测试：校验 PIPL 单独同意/撤回、数据可携带性导出与会员注销匿名化端点契约。
 * 复用约定：内存 RPC 桩驱动，不连接数据库；上下文由 createProductScope 构造。
 * 关键约束：顾客身份由服务端推导，不信任客户端 customer_id；导出不含 openid；注销后匿名化快照。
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
const TOKEN = 'c'.repeat(64)
const auth = { sceneToken: TOKEN, wxLoginCode: 'wx-code' }

function makeCtx(path: string, body: Record<string, unknown>) {
    const rawBody = JSON.stringify(body)
    const scope = createProductScope({ requestId: 'req-7', startedAt: NOW })
    scope.tenantId = 1
    return {
        request: {
            event: null,
            requestId: 'req-7',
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

const verifier: SceneCustomerVerifier = async (input) => {
    if (input.sceneToken !== TOKEN) throw new SceneCustomerError(401, 'SCENE_TOKEN_INVALID', '场景令牌无效')
    return { tenantId: input.tenantId, customerId: 9, sceneCode: 'MALL001', openid: 'openid-9' }
}

function complianceRpc(overrides: Record<string, unknown> = {}) {
    return {
        customerAddressList: vi.fn(async () => ({ items: [] })),
        customerAddressUpsert: vi.fn(async () => ({ id: 1 })),
        customerAddressDelete: vi.fn(async () => ({ id: 1 })),
        customerReviewCreate: vi.fn(async () => ({ id: 1 })),
        customerReviewFollowUp: vi.fn(async () => ({ id: 1 })),
        sensitiveCheck: vi.fn(async () => ({ level: 'PASS' })),
        memberConsentUpsert: vi.fn(async () => ({ id: 1, agreed: true })),
        memberConsentList: vi.fn(async () => [{ consentType: 'PRIVACY_POLICY', version: 'v1' }]),
        memberDataExport: vi.fn(async () => ({ customer: { id: 9 }, addresses: [], orders: [] })),
        memberAnonymize: vi.fn(async () => ({ customerId: 9, anonymized: true })),
        stockState: vi.fn(async () => ({ spuId: 1, stockState: 'SUFFICIENT' })),
        dailyLoginClaim: vi.fn(async () => ({ amount: 100, isIdempotent: false })),
        favoriteToggle: vi.fn(async () => ({ favorited: true })),
        favoriteList: vi.fn(async () => ({ items: [] })),
        viewHistoryAdd: vi.fn(async () => ({ refType: 'SPU', refId: 1 })),
        viewHistoryList: vi.fn(async () => []),
        ...overrides,
    }
}

describe('合规数据库迁移', () => {
    it('0089 与 0140 逐字一致且四项函数仅授 service_role', () => {
        expect(read('modules/miniprogram/database/schema/0089_miniprogram_compliance.sql')).toBe(
            read('modules/miniprogram/database/migrations/0140_miniprogram_compliance.sql'),
        )
        const sql = read('modules/miniprogram/database/schema/0089_miniprogram_compliance.sql')
        for (const fn of ['member_consent_upsert', 'member_consent_list', 'member_data_export', 'member_anonymize']) {
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${fn}`)
        }
        expect(sql).toContain('address_snapshot = \'{"anonymized":true}\'::jsonb')
    })
})

describe('PIPL 同意、导出与注销端点', () => {
    it('单独同意与撤回按服务端推导的顾客身份留痕', async () => {
        const rpc = complianceRpc()
        const routes = createCustomerRoutes(rpc, verifier)
        await routes.find((item) => item.path === PRODUCT_PATHS.customerConsentUpsert)?.handler(
            makeCtx(PRODUCT_PATHS.customerConsentUpsert, {
                ...auth, consentType: 'PRIVACY_POLICY', version: 'v1', agreed: true,
            }),
        )
        await routes.find((item) => item.path === PRODUCT_PATHS.customerConsentUpsert)?.handler(
            makeCtx(PRODUCT_PATHS.customerConsentUpsert, {
                ...auth, consentType: 'PHONE_NUMBER', version: 'v1', agreed: false, customerId: 999,
            }),
        )
        expect(rpc.memberConsentUpsert).toHaveBeenCalledWith(1, {
            customerId: 9, consentType: 'PRIVACY_POLICY', version: 'v1', agreed: true,
        })
        expect(rpc.memberConsentUpsert).toHaveBeenCalledWith(1, {
            customerId: 9, consentType: 'PHONE_NUMBER', version: 'v1', agreed: false,
        })
        await routes.find((item) => item.path === PRODUCT_PATHS.customerConsentList)?.handler(
            makeCtx(PRODUCT_PATHS.customerConsentList, auth),
        )
        expect(rpc.memberConsentList).toHaveBeenCalledWith(1, 9)
    })

    it('数据导出与会员注销强制按服务端顾客归属执行', async () => {
        const rpc = complianceRpc()
        const routes = createCustomerRoutes(rpc, verifier)
        const exported = await routes.find((item) => item.path === PRODUCT_PATHS.customerDataExport)?.handler(
            makeCtx(PRODUCT_PATHS.customerDataExport, auth),
        )
        expect(exported?.status).toBe(200)
        expect(rpc.memberDataExport).toHaveBeenCalledWith(1, 9)
        await routes.find((item) => item.path === PRODUCT_PATHS.customerAnonymize)?.handler(
            makeCtx(PRODUCT_PATHS.customerAnonymize, auth),
        )
        expect(rpc.memberAnonymize).toHaveBeenCalledWith(1, 9)
    })

    it('非法同意类型返回 400，导出顾客不存在返回 404', async () => {
        const routes = createCustomerRoutes(complianceRpc({ memberDataExport: async () => null }), verifier)
        await expect(routes.find((item) => item.path === PRODUCT_PATHS.customerConsentUpsert)?.handler(
            makeCtx(PRODUCT_PATHS.customerConsentUpsert, {
                ...auth, consentType: 'INVALID', version: 'v1', agreed: true,
            }),
        )).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(routes.find((item) => item.path === PRODUCT_PATHS.customerDataExport)?.handler(
            makeCtx(PRODUCT_PATHS.customerDataExport, auth),
        )).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
    })
})

describe('端侧合规页面契约', () => {
    it('协议页使用服务端 AST 渲染，会员中心提供导出与注销入口', () => {
        const terms = read('miniprogram/packages/mall/terms/index.js')
        const member = read('miniprogram/packages/business/member/index.js')
        const memberWxml = read('miniprogram/packages/business/member/index.wxml')
        expect(terms).toContain('fetchStaticPage')
        expect(terms).toContain('upsertConsent')
        expect(terms).toContain('RICH_TAGS')
        expect(member).toContain('exportCustomerData')
        expect(member).toContain('anonymizeCustomer')
        expect(member).toContain('fetchConsents')
        expect(memberWxml).toContain('导出本人数据')
        expect(memberWxml).toContain('注销账号')
    })
})
