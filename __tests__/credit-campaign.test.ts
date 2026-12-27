/**
 * 积分活动与明细测试：校验 0069/0070 同步、每日登录幂等发放与明细/导出端点。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：领取按日幂等且走 credit_grant(source='CAMPAIGN')；导出仅返回脱敏流水白名单。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CreditRpc } from '../cloudfunctions/credit/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { CreditEndpoint } from '../cloudfunctions/credit/credit.contracts'
import { createCreditScope, type CreditScope } from '../cloudfunctions/credit/middleware'
import { buildRoutes } from '../cloudfunctions/credit/routes'
import { campaignClaimSchema, creditLedgerListSchema, creditTrendSchema } from '../cloudfunctions/credit/routes/fields'
import { CREDIT_PATHS } from '../cloudfunctions/credit/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<CreditScope> {
    const scope = createCreditScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/admin/campaign/claim',
            path: '/admin/campaign/claim',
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

const FUNCTIONS = [
    'credit_campaign_upsert(bigint, jsonb)',
    'credit_campaign_list(bigint)',
    'credit_campaign_claim(bigint, jsonb)',
    'credit_ledger_list(bigint, jsonb)',
    'credit_trend(bigint, integer)',
    'credit_export(bigint, integer)',
    'credit_ledger_platform(bigint)',
]

describe('积分活动与明细数据模型', () => {
    it('0069/0120 与 0070/0121 逐字同步，两表 FORCE RLS 与按日唯一键完整', () => {
        const domain = read('modules/mall/credit/database/schema/0069_credit_campaign_domain.sql')
        const rpc = read('modules/mall/credit/database/schema/0070_credit_campaign_rpc.sql')
        expect(domain).toBe(read('modules/mall/credit/database/migrations/0120_credit_campaign_domain.sql'))
        expect(rpc).toBe(read('modules/mall/credit/database/migrations/0121_credit_campaign_rpc.sql'))
        expect(domain).toContain("'credit_campaign', 'credit_campaign_claim'")
        expect(domain).toContain('CONSTRAINT uq_credit_campaign_claim UNIQUE (tenant_id, campaign_id, customer_id, claim_date)')
        expect(domain).toContain("EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl)")
        expect(rpc).toContain("'source', 'CAMPAIGN'")
        expect(rpc).toContain('public.credit_grant(')
        for (const signature of FUNCTIONS) {
            expect(rpc).toContain(`'${signature}'`)
        }
    })
})

describe('积分活动与明细接口', () => {
    it('字段校验拒绝非法活动码、流水类型与趋势天数', () => {
        expect(campaignClaimSchema.safeParse({ campaignCode: 'DAILY_LOGIN', customerId: 1 }).success).toBe(true)
        expect(campaignClaimSchema.safeParse({ campaignCode: 'A B', customerId: 1 }).success).toBe(false)
        expect(creditLedgerListSchema.safeParse({ eventType: 'GRANT' }).success).toBe(true)
        expect(creditLedgerListSchema.safeParse({ eventType: 'UNKNOWN' }).success).toBe(false)
        expect(creditTrendSchema.safeParse({ days: 91 }).success).toBe(false)
    })

    it('契约端点与装配路径一致，总路由 18 条', () => {
        expect(CreditEndpoint.ADMIN_CAMPAIGN_LIST).toBe(`/credit${CREDIT_PATHS.adminCampaignList}`)
        expect(CreditEndpoint.INTERNAL_CAMPAIGN_CLAIM).toBe(`/credit${CREDIT_PATHS.internalCampaignClaim}`)
        const routes = buildRoutes({} as CreditRpc)
        expect(routes).toHaveLength(18)
        for (const path of Object.values(CREDIT_PATHS)) {
            expect(routes.find((item) => item.path === path)?.guards?.length).toBe(5)
        }
    })

    it('活动领取与趋势处理器透传租户和参数，非法入参归一为 400', async () => {
        const rpc = {} as CreditRpc
        let claim: { tenantId: number; code: string; customerId: number } | null = null
        let trendDays: number | null = null
        rpc.campaignClaim = async (tenantId, campaignCode, customerId) => {
            claim = { tenantId, code: campaignCode, customerId }
            return { amount: 20, isIdempotent: false }
        }
        rpc.trend = async (_tenantId, days) => {
            trendDays = days
            return { items: [] }
        }
        const routes = buildRoutes(rpc)
        const claimRoute = routes.find((item) => item.path === CREDIT_PATHS.adminCampaignClaim)
        const trendRoute = routes.find((item) => item.path === CREDIT_PATHS.adminTrend)
        if (claimRoute === undefined || trendRoute === undefined) throw new Error('缺少积分明细路由')
        const claimed = await claimRoute.handler(
            makeCtx(JSON.stringify({ campaignCode: 'DAILY_LOGIN', customerId: 9 })),
        )
        expect(claimed.status).toBe(200)
        expect(claim).toEqual({ tenantId: 1, code: 'DAILY_LOGIN', customerId: 9 })
        const trended = await trendRoute.handler(makeCtx(JSON.stringify({ days: 7 })))
        expect(trended.status).toBe(200)
        expect(trendDays).toBe(7)
        await expect(claimRoute.handler(makeCtx('{"campaignCode":"A B","customerId":0}'))).rejects.toMatchObject({
            status: 400,
        })
    })

    it('Web 积分明细页、服务与菜单种子齐备且按 credit:read 授权', () => {
        const meta = read('modules/mall/credit/pages/ledger/Ledger.page.ts')
        const page = read('modules/mall/credit/pages/ledger/LedgerPage.tsx')
        const service = read('modules/mall/credit/services/credit.service.ts')
        const seed = read('modules/mall/credit/database/seeds/0014_credit_ledger_menu_seed.sql')
        expect(meta).toContain('CreditPermission.READ')
        expect(page).toContain('creditService.ledgerList')
        expect(page).toContain('导出 CSV')
        expect(service).toContain("'/admin/campaign/list'")
        expect(service).toContain("'/admin/ledger-platform'")
        expect(seed).toContain("('/credit/ledger', 'permission', 'credit:read')")
    })
})
