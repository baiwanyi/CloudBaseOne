/**
 * 优惠券域测试：校验 0046/0047 迁移同步、券生命周期幂等约束、云函数端点与 Web 管理页。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：管理面按 coupon:read/coupon:manage 守卫，内部面按内部密钥守卫；抵扣金额由服务端重算。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MemberRpc } from '../cloudfunctions/member/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { CouponEndpoint, CouponPermission } from '../cloudfunctions/member/member.contracts'
import { createMemberScope, type MemberScope } from '../cloudfunctions/member/middleware/context'
import { buildRoutes } from '../cloudfunctions/member/routes'
import { couponGrantSchema, couponTemplateUpsertSchema, couponUseSchema } from '../cloudfunctions/member/routes/fields'
import { MEMBER_PATHS } from '../cloudfunctions/member/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<MemberScope> {
    const scope = createMemberScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/coupon/template/list',
            path: '/coupon/template/list',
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

const COUPON_FUNCTIONS = [
    '_coupon_code(bigint)',
    'coupon_template_upsert(bigint, jsonb)',
    'coupon_template_list(bigint, jsonb)',
    '_coupon_grant(bigint, bigint, bigint, text, text)',
    'coupon_issue(bigint, jsonb)',
    'coupon_receive(bigint, jsonb)',
    'coupon_use(bigint, jsonb)',
    'coupon_refund(bigint, jsonb)',
    'coupon_expire(bigint, integer)',
    'coupon_stats(bigint)',
    'coupon_my_list(bigint, jsonb)',
]

describe('优惠券域数据模型与 RPC', () => {
    it('0046/0097 与 0047/0098 逐字同步，三表 FORCE RLS 与幂等唯一键完整', () => {
        const domain = read('modules/mall/member/database/schema/0046_coupon_domain.sql')
        const rpc = read('modules/mall/member/database/schema/0047_coupon_rpc.sql')
        expect(domain).toBe(read('modules/mall/member/database/migrations/0097_coupon_domain.sql'))
        expect(rpc).toBe(read('modules/mall/member/database/migrations/0098_coupon_rpc.sql'))
        for (const table of ['coupon_template', 'user_coupon', 'coupon_log']) {
            expect(domain).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table}`)
        }
        expect(domain).toContain("'coupon_template', 'user_coupon', 'coupon_log'")
        expect(domain).toContain("EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl)")
        expect(domain).toContain('CONSTRAINT uq_user_coupon_receive UNIQUE (tenant_id, customer_id, template_id, receive_batch)')
        expect(domain).toContain('CREATE UNIQUE INDEX IF NOT EXISTS uq_user_coupon_use_order ON cbos.user_coupon (tenant_id, order_id, template_id)')
        expect(domain).toContain("CONSTRAINT ck_coupon_log_action CHECK (action IN ('RECEIVE', 'USE', 'REFUND', 'EXPIRE'))")
        expect(rpc).toContain("EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn)")
        expect(rpc).toContain("EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', fn)")
        for (const signature of COUPON_FUNCTIONS) {
            expect(rpc).toContain(`'${signature}'`)
        }
    })

    it('核销与回退按服务端重算与幂等键执行，过期扫描限制单次处理条数', () => {
        const rpc = read('modules/mall/member/database/schema/0047_coupon_rpc.sql')
        expect(rpc).toContain('v_discount := LEAST(v_template.value_cents, v_goods)')
        expect(rpc).toContain('v_discount := round(v_goods::numeric * (1 - v_template.discount_rate))::bigint')
        expect(rpc).toContain('IF FOUND AND v_existing.id = v_coupon_id THEN')
        expect(rpc).toContain("SELECT l.detail_json INTO v_log FROM cbos.coupon_log AS l")
        expect(rpc).toContain("COALESCE((v_log->>'discountCents')::bigint, 0)")
        expect(rpc).toContain('ORDER BY u.id LIMIT v_limit FOR UPDATE')
        expect(rpc).toContain('u.customer_id = v_customer_id')
    })
})

describe('优惠券接口校验与路由', () => {
    it('模板、发放与核销字段校验拒绝非法折扣率、金额与归属', () => {
        const base = {
            type: 'FULL_REDUCTION',
            name: '满减券',
            valueCents: 200,
            discountRate: '1.0000',
            minAmountCents: 1000,
            totalCount: 10,
            perUserLimit: 2,
            startAt: '2026-01-01T00:00:00Z',
            endAt: '2027-01-01T00:00:00Z',
        }
        expect(couponTemplateUpsertSchema.safeParse(base).success).toBe(true)
        expect(couponTemplateUpsertSchema.safeParse({ ...base, discountRate: '1.5' }).success).toBe(false)
        expect(couponTemplateUpsertSchema.safeParse({ ...base, endAt: '2025-01-01T00:00:00Z' }).success).toBe(true)
        expect(couponGrantSchema.safeParse({ templateId: 1, customerId: 2 }).success).toBe(true)
        expect(couponGrantSchema.safeParse({ templateId: 0, customerId: 2 }).success).toBe(false)
        expect(
            couponUseSchema.safeParse({ userCouponId: 1, customerId: 2, orderId: 3, goodsAmountCents: -1 }).success,
        ).toBe(false)
    })

    it('契约端点与装配路径一致，管理面与内部面守卫独立', () => {
        expect(CouponEndpoint.TEMPLATE_LIST).toBe(`/member${MEMBER_PATHS.couponTemplateList}`)
        expect(CouponEndpoint.INTERNAL_USE).toBe(`/member${MEMBER_PATHS.internalCouponUse}`)
        expect(CouponPermission.READ).toBe('coupon:read')
        expect(CouponPermission.MANAGE).toBe('coupon:manage')
        const routes = buildRoutes({} as MemberRpc)
        expect(routes).toHaveLength(20)
        for (const path of [
            MEMBER_PATHS.couponTemplateList,
            MEMBER_PATHS.couponTemplateUpsert,
            MEMBER_PATHS.couponIssue,
            MEMBER_PATHS.couponStats,
            MEMBER_PATHS.couponMyList,
        ]) {
            expect(routes.find((item) => item.path === path)?.guards?.length).toBe(5)
        }
        for (const path of [
            MEMBER_PATHS.internalCouponReceive,
            MEMBER_PATHS.internalCouponUse,
            MEMBER_PATHS.internalCouponRefund,
            MEMBER_PATHS.internalCouponExpire,
        ]) {
            expect(routes.find((item) => item.path === path)?.guards?.length).toBe(5)
        }
    })

    it('核销与发放处理器透传租户和入参，非法参数归一为 400', async () => {
        const rpc = {} as MemberRpc
        let captured: { tenantId: number; payload: unknown } | null = null
        rpc.couponUse = async (tenantId, payload) => {
            captured = { tenantId, payload }
            return { couponId: 1, orderId: 9, discountCents: 200, isIdempotent: false }
        }
        const routes = buildRoutes(rpc)
        const use = routes.find((item) => item.path === MEMBER_PATHS.internalCouponUse)
        if (use === undefined) throw new Error('缺少内部核销路由')
        const result = await use.handler(
            makeCtx(JSON.stringify({ userCouponId: 1, customerId: 2, orderId: 9, goodsAmountCents: 1500 })),
        )
        expect(result.status).toBe(200)
        expect(captured).toEqual({
            tenantId: 1,
            payload: { userCouponId: 1, customerId: 2, orderId: 9, goodsAmountCents: 1500 },
        })
        await expect(use.handler(makeCtx('{"userCouponId":0}'))).rejects.toMatchObject({ status: 400 })
    })

    it('Web 券管理页、服务与菜单种子齐备且按 coupon:manage 控制写操作', () => {
        const meta = read('modules/mall/member/pages/coupons/Coupons.page.ts')
        const page = read('modules/mall/member/pages/coupons/CouponsPage.tsx')
        const service = read('modules/mall/member/services/coupon.service.ts')
        const seed = read('modules/mall/member/database/seeds/0008_coupon_menu_seed.sql')
        expect(meta).toContain('CouponPermission.READ')
        expect(meta).toContain('isMenu: true')
        expect(page).toContain('CouponPermission.MANAGE')
        expect(page).toContain('zodResolver')
        expect(page).toContain('couponService.upsertTemplate')
        expect(service).toContain("'/coupon/template/upsert'")
        expect(service).toContain("'/coupon/issue'")
        expect(seed).toContain("('/member/coupons', 'permission', 'coupon:read')")
        expect(seed).toContain("('/member/coupons', 'groupKey', 'member')")
    })
})
