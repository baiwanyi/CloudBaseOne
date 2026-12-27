/**
 * 阶段 3 全链路验收测试：核对商城闭环、营销券叠加、售后账本、内容风控、经营预估、官网与客服的关键契约。
 * 复用约定：以 SQL 源码、契约端点与预渲染产物的静态断言为主，不连接数据库；真实行为由线上冒烟验证。
 * 关键约束：覆盖 M3 门禁涉及的商城全链路、售后账本一致性与公开字段白名单。
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CreditEndpoint } from '../cloudfunctions/credit/credit.contracts'
import { DashboardEndpoint } from '../cloudfunctions/dashboard/dashboard.contracts'
import { MarketingEndpoint, MarketingPermission } from '../cloudfunctions/marketing/marketing.contracts'
import { CouponEndpoint, CouponPermission } from '../cloudfunctions/member/member.contracts'
import { OrderEndpoint, OrderPublicEndpoint } from '../cloudfunctions/order/order.contracts'
import { ProductEndpoint, ProductPublicEndpoint } from '../cloudfunctions/product/product.contracts'
import { CsEndpoint } from '../cloudfunctions/service/cs.contracts'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('阶段 3 全链路验收', () => {
    it('商城 6.2 浏览→场景解析→结算重算→下单→签收闭环齐全', () => {
        const mallOrder = read('modules/mall/mall/database/schema/0042_mall_order.sql')
        const fulfillment = read('modules/mall/mall/database/schema/0043_mall_fulfillment.sql')
        const scene = read('modules/mall/scene/database/schema/0061_scene_engagement_rpc.sql')
        expect(OrderPublicEndpoint.MALL_CHECKOUT).toBe('/order/public/mall/checkout')
        expect(OrderPublicEndpoint.MALL_ORDER_CREATE).toBe('/order/public/mall/order/create')
        expect(OrderEndpoint.AFTER_SALE_AUDIT).toBe('/order/after-sale/audit')
        expect(mallOrder).toContain('public.mall_checkout_preview')
        expect(mallOrder).toContain('v_freight := public._mall_freight_calculate')
        expect(fulfillment).toContain("public.order_transition(v_row.tenant_id, v_row.order_id, 4, '物流签收完成')")
        expect(scene).toContain('public.scene_visit_log_add')
        expect(read('modules/mall/mall/freight.ts')).toContain('export function calculateFreightCents')
    })

    it('售后双人分离审核与三条会员账本回退一致', () => {
        const afterSale = read('modules/mall/order/database/schema/0044_aftersale_domain.sql')
        expect(OrderEndpoint.AFTER_SALE_SUBMIT).toBe('/order/after-sale/submit')
        expect(afterSale).toContain('CONSTRAINT ck_after_sale_separation CHECK (audit_by IS NULL OR audit_by <> submit_by)')
        expect(afterSale).toContain('public.payment_refund_apply')
        expect(afterSale).toContain('public.payment_refund_audit')
        expect(afterSale).toContain("'REFUND_REVERSE', -v_growth_used")
        expect(afterSale).toContain("'REFUND_REVERSE', v_point_used")
        expect(afterSale).toContain("'REVERSE', v_wallet_used")
    })

    it('优惠叠加顺序与券生命周期按服务端权威执行', () => {
        const promotion = read('modules/mall/marketing/database/schema/0049_promotion_rpc.sql')
        expect(MarketingEndpoint.INTERNAL_PROMOTION_CALC).toBe('/marketing/internal/promotion/calc')
        expect(CouponEndpoint.INTERNAL_USE).toBe('/member/internal/coupon/use')
        expect(CouponPermission.MANAGE).toBe('coupon:manage')
        expect(MarketingPermission.MANAGE).toBe('promotion:manage')
        expect(promotion).toContain('v_point_cap := floor(GREATEST(v_after_activity - v_coupon_applied, 0) * 0.5)::bigint;')
        expect(promotion).toContain('v_round_applied := LEAST(v_round,')
        expect(read('modules/mall/member/database/schema/0046_coupon_domain.sql')).toContain(
            'CONSTRAINT uq_user_coupon_receive UNIQUE (tenant_id, customer_id, template_id, receive_batch)',
        )
    })

    it('内容发现、敏感词分级、内容审核与风控告警闭环齐全', () => {
        const discovery = read('modules/mall/mall/database/schema/0053_discovery_rpc.sql')
        const audit = read('modules/mall/content/database/schema/0057_content_audit_rpc.sql')
        const risk = read('modules/mall/mall/database/schema/0059_risk_rpc.sql')
        expect(discovery).toContain('public.search_log')
        expect(discovery).toContain('public.favorite_toggle')
        expect(audit).toContain("v_level := 'BLOCK'")
        expect(audit).toContain('v_row.submit_by = v_audit_by')
        expect(risk).toContain('WHERE status = 0 DO NOTHING')
        expect(existsSync(resolve(process.cwd(), 'apps/src/pages/Sites/website/dist/index.html'))).toBe(true)
    })

    it('经营预估、积分活动明细与评价公开脱敏齐全', () => {
        const dashboard = read('modules/mall/dashboard/database/schema/0068_dashboard_rpc.sql')
        const credit = read('modules/mall/credit/database/schema/0070_credit_campaign_rpc.sql')
        const review = read('modules/mall/product/database/schema/0051_product_review.sql')
        expect(DashboardEndpoint.PREFETCH).toBe('/dashboard/admin/prefetch')
        expect(CreditEndpoint.ADMIN_LEDGER_PLATFORM).toBe('/credit/admin/ledger-platform')
        expect(ProductPublicEndpoint.REVIEWS_LIST).toBe('/product/public/reviews/list')
        expect(dashboard).toContain('moving_avg_7d')
        expect(credit).toContain('public.credit_campaign_claim')
        const publicStart = review.indexOf('CREATE OR REPLACE FUNCTION public.review_public_list')
        expect(review.slice(publicStart)).not.toContain('customer_id')
    })

    it('官网预渲染与智能客服三级路由闭环齐全', () => {
        const cs = read('modules/mall/cs/database/schema/0074_cs_rpc.sql')
        const website = read('packages/database/schema/0072_website_rpc.sql')
        expect(CsEndpoint.PUBLIC_MESSAGE_APPEND).toBe('/service/public/cs/message/append')
        expect(cs).toContain("'SKIPPED', 'AI_NOT_CONFIGURED'")
        expect(cs).toContain("v_today_count >= v_quota")
        expect(website).toContain('public.contact_submit')
        expect(website).toContain("v_phone_mask := '****' || right(v_phone, 4)")
        for (const path of ['', 'product', 'pricing', 'help', 'contact', 'tenant/demo', 'help/getting-started']) {
            expect(existsSync(resolve(process.cwd(), `apps/src/pages/Sites/website/dist${path ? `/${path}` : ''}/index.html`))).toBe(true)
        }
    })

    it('阶段 3 验收单覆盖 3.1–3.11、M3 门禁、安全核验与遗留项', () => {
        const doc = read('docs/acceptance-stage3.md')
        expect(doc).toContain('# 阶段 3 验收单')
        for (let index = 1; index <= 11; index += 1) {
            expect(doc).toContain(`| 3.${index} |`)
        }
        expect(doc).toContain('## 5. M3 门禁核对')
        expect(doc).toContain('## 6. 安全与数据核验')
        expect(doc).toContain('## 7. 遗留项与阻塞')
        expect(doc).toContain('94 文件 / 594 项通过')
        expect(ProductEndpoint.REVIEWS_AUDIT).toBe('/product/reviews/audit')
    })
})
