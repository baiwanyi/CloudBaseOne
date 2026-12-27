/**
 * 营销活动云函数与页面测试：校验 0048/0049 同步、叠加顺序、字段校验与路由装配。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：同类活动取最优不叠加；券先扣、积分抵现 ≤ 应付 50%、员工折扣与抹零后置；内部面按密钥鉴权。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MarketingRpc } from '../cloudfunctions/marketing/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { MarketingEndpoint, MarketingPermission } from '../cloudfunctions/marketing/marketing.contracts'
import { createMarketingScope, type MarketingScope } from '../cloudfunctions/marketing/middleware'
import { buildRoutes } from '../cloudfunctions/marketing/routes'
import { promotionApplySchema, promotionCalcSchema, promotionUpsertSchema } from '../cloudfunctions/marketing/routes/fields'
import { MARKETING_PATHS } from '../cloudfunctions/marketing/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<MarketingScope> {
    const scope = createMarketingScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/promotion/list',
            path: '/promotion/list',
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
    'promotion_activity_upsert(bigint, jsonb)',
    'promotion_activity_list(bigint, jsonb)',
    'promotion_calc(bigint, jsonb)',
    'promotion_apply(bigint, jsonb)',
]

describe('营销活动数据模型与叠加顺序', () => {
    it('0048/0099 与 0049/0100 逐字同步，两表 FORCE RLS 与命中日志唯一键完整', () => {
        const domain = read('modules/mall/marketing/database/schema/0048_promotion_domain.sql')
        const rpc = read('modules/mall/marketing/database/schema/0049_promotion_rpc.sql')
        expect(domain).toBe(read('modules/mall/marketing/database/migrations/0099_promotion_domain.sql'))
        expect(rpc).toBe(read('modules/mall/marketing/database/migrations/0100_promotion_rpc.sql'))
        expect(domain).toContain("'promotion_activity', 'promotion_hit_log'")
        expect(domain).toContain("EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl)")
        expect(domain).toContain('CONSTRAINT uq_promotion_hit_order UNIQUE (tenant_id, order_id, activity_id)')
        expect(rpc).toContain("EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn)")
        for (const signature of FUNCTIONS) {
            expect(rpc).toContain(`'${signature}'`)
        }
    })

    it('服务端按固定顺序重算，同类活动取最优且积分抵现不超过券后 50%', () => {
        const rpc = read('modules/mall/marketing/database/schema/0049_promotion_rpc.sql')
        expect(rpc).toContain('IF v_reduction > v_full_reduction THEN')
        expect(rpc).toContain('IF v_reduction > v_full_discount THEN')
        expect(rpc).toContain('v_coupon_applied := LEAST(v_coupon, v_after_activity);')
        expect(rpc).toContain('v_point_cap := floor(GREATEST(v_after_activity - v_coupon_applied, 0) * 0.5)::bigint;')
        expect(rpc).toContain('v_employee := floor(')
        expect(rpc).toContain('v_round_applied := LEAST(v_round,')
        expect(rpc).toContain('v_freight_applied := CASE WHEN v_freight_waived THEN 0 ELSE v_freight END;')
        expect(rpc).toContain("ON CONFLICT (tenant_id, order_id, activity_id) DO NOTHING")
    })
})

describe('营销活动字段校验与路由', () => {
    it('规则白名单严格校验，结算落库必须携带订单号', () => {
        const base = {
            type: 'FULL_REDUCTION',
            name: '满减活动',
            rules: { minAmountCents: 1000, discountCents: 200 },
            startAt: '2026-01-01T00:00:00Z',
            endAt: '2027-01-01T00:00:00Z',
        }
        expect(promotionUpsertSchema.safeParse(base).success).toBe(true)
        expect(promotionUpsertSchema.safeParse({ ...base, rules: { evil: 1 } }).success).toBe(false)
        expect(
            promotionUpsertSchema.safeParse({ ...base, rules: { discountRateMilli: 1000 } }).success,
        ).toBe(false)
        expect(promotionCalcSchema.safeParse({ goodsAmountCents: 1500 }).success).toBe(true)
        expect(promotionApplySchema.safeParse({ goodsAmountCents: 1500 }).success).toBe(false)
        expect(promotionCalcSchema.safeParse({ goodsAmountCents: -1 }).success).toBe(false)
    })

    it('契约端点与路由装配一致，管理面与内部面守卫独立', () => {
        expect(MarketingEndpoint.PROMOTION_LIST).toBe(`/marketing${MARKETING_PATHS.promotionList}`)
        expect(MarketingEndpoint.INTERNAL_PROMOTION_APPLY).toBe(`/marketing${MARKETING_PATHS.internalPromotionApply}`)
        expect(MarketingPermission.MANAGE).toBe('promotion:manage')
        const routes = buildRoutes({} as MarketingRpc)
        expect(routes).toHaveLength(20)
        for (const route of routes) {
            expect(route.method).toBe('POST')
            expect(route.guards?.length).toBe(route.path.startsWith('/public/') ? 2 : 5)
        }
    })

    it('内部重算处理器透传租户与结算意图，非法参数归一为 400', async () => {
        const rpc = {} as MarketingRpc
        let captured: { tenantId: number; payload: unknown } | null = null
        rpc.promotionCalc = async (tenantId, payload) => {
            captured = { tenantId, payload }
            return {
                goodsAmountCents: 1500,
                activityDiscountCents: 200,
                couponDiscountCents: 0,
                pointDiscountCents: 0,
                employeeDiscountCents: 0,
                roundCents: 0,
                freightFeeCents: 0,
                freightWaived: true,
                payableAmountCents: 1300,
                hitActivities: [],
            }
        }
        const routes = buildRoutes(rpc)
        const calc = routes.find((item) => item.path === MARKETING_PATHS.internalPromotionCalc)
        if (calc === undefined) throw new Error('缺少内部重算路由')
        const result = await calc.handler(makeCtx(JSON.stringify({ goodsAmountCents: 1500, quantity: 2 })))
        expect(result.status).toBe(200)
        expect(captured).toEqual({ tenantId: 1, payload: { goodsAmountCents: 1500, quantity: 2 } })
        await expect(calc.handler(makeCtx('{"goodsAmountCents":-1}'))).rejects.toMatchObject({ status: 400 })
    })

    it('Web 活动管理页、服务与菜单种子齐备且按 promotion:manage 控制写操作', () => {
        const meta = read('modules/mall/marketing/pages/promotions/Promotions.page.ts')
        const page = read('modules/mall/marketing/pages/promotions/PromotionsPage.tsx')
        const service = read('modules/mall/marketing/services/promotion.service.ts')
        const seed = read('modules/mall/marketing/database/seeds/0009_promotion_menu_seed.sql')
        expect(meta).toContain('MarketingPermission.READ')
        expect(meta).toContain('isMenu: true')
        expect(page).toContain('MarketingPermission.MANAGE')
        expect(page).toContain('zodResolver')
        expect(page).toContain('promotionService.upsertPromotion')
        expect(service).toContain("'/promotion/upsert'")
        expect(seed).toContain("('/marketing/promotions', 'permission', 'promotion:read')")
        expect(seed).toContain("('/marketing/promotions', 'groupKey', 'marketing')")
    })
})
