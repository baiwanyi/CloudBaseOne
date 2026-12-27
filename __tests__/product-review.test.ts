/**
 * 商品评价测试：校验 0051/0102 同步、审核状态机与公开脱敏，以及云函数/Web 端点装配。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：一单一 SKU 一评；审核通过后才公开，公开结果不含顾客与订单标识。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ProductRpc } from '../cloudfunctions/product/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { createProductScope, type ProductScope } from '../cloudfunctions/product/middleware'
import { ProductEndpoint, ProductPublicEndpoint } from '../cloudfunctions/product/product.contracts'
import { buildRoutes } from '../cloudfunctions/product/routes'
import { reviewAuditSchema, reviewPublicListSchema, reviewReplySchema } from '../cloudfunctions/product/routes/fields'
import { PRODUCT_PATHS } from '../cloudfunctions/product/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<ProductScope> {
    const scope = createProductScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-staff'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/reviews/list',
            path: '/reviews/list',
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

describe('商品评价数据模型', () => {
    it('0051 与 0102 逐字同步，三表 FORCE RLS 与幂等唯一键完整', () => {
        const sql = read('modules/mall/product/database/schema/0051_product_review.sql')
        expect(sql).toBe(read('modules/mall/product/database/migrations/0102_product_review.sql'))
        expect(sql).toContain("'product_review', 'review_image', 'review_reply'")
        expect(sql).toContain("EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl)")
        expect(sql).toContain('CONSTRAINT uq_product_review_order_sku UNIQUE (tenant_id, order_id, spu_id, sku_id)')
        expect(sql).toContain('CONSTRAINT uq_review_reply UNIQUE (tenant_id, review_id)')
        expect(sql).toContain("EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn)")
        for (const signature of [
            'review_submit(bigint, jsonb)',
            'review_audit(bigint, jsonb)',
            'review_reply_upsert(bigint, jsonb)',
            'review_list(bigint, jsonb)',
            'review_stats(bigint, bigint)',
            'review_public_list(bigint, bigint, integer)',
        ]) {
            expect(sql).toContain(`'${signature}'`)
        }
    })

    it('仅已完成商城订单可评价，审核后公开且公开查询脱敏', () => {
        const sql = read('modules/mall/product/database/schema/0051_product_review.sql')
        expect(sql).toContain("v_order.channel <> 'MALL' OR v_order.customer_id IS DISTINCT FROM v_customer_id")
        expect(sql).toContain('v_order.status <> 4')
        expect(sql).toContain('r.status = 1')
        expect(sql).toContain('v_row.status <> 0')
        const publicStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.review_public_list')
        const publicSql = sql.slice(publicStart)
        expect(publicSql).not.toContain('customer_id')
        expect(publicSql).not.toContain('order_id')
    })
})

describe('商品评价接口与路由', () => {
    it('字段校验拒绝非法评分状态与回复内容', () => {
        expect(reviewAuditSchema.safeParse({ id: 1, status: 1 }).success).toBe(true)
        expect(reviewAuditSchema.safeParse({ id: 1, status: 0 }).success).toBe(false)
        expect(reviewReplySchema.safeParse({ reviewId: 1, content: '感谢支持' }).success).toBe(true)
        expect(reviewReplySchema.safeParse({ reviewId: 1, content: '' }).success).toBe(false)
        expect(reviewPublicListSchema.safeParse({ spuId: 1 }).success).toBe(true)
        expect(reviewPublicListSchema.safeParse({ spuId: 0 }).success).toBe(false)
    })

    it('契约端点与路由装配一致，管理面与公开面守卫独立', () => {
        expect(ProductEndpoint.REVIEWS_AUDIT).toBe(`/product${PRODUCT_PATHS.reviewsAudit}`)
        expect(ProductPublicEndpoint.REVIEWS_LIST).toBe(`/product${PRODUCT_PATHS.publicReviewsList}`)
        const routes = buildRoutes({} as ProductRpc)
        expect(routes).toHaveLength(49)
        for (const path of [
            PRODUCT_PATHS.reviewsList,
            PRODUCT_PATHS.reviewsAudit,
            PRODUCT_PATHS.reviewsReply,
            PRODUCT_PATHS.reviewsStats,
        ]) {
            expect(routes.find((item) => item.path === path)?.guards?.length).toBe(5)
        }
        expect(routes.find((item) => item.path === PRODUCT_PATHS.publicReviewsList)?.guards?.length).toBe(2)
    })

    it('审核与回复身份取会话 uid，公开列表透传租户与限制条数', async () => {
        const rpc = {} as ProductRpc
        let auditPayload: unknown = null
        let publicArgs: { tenantId: number; spuId: number; limit: number } | null = null
        rpc.reviewAudit = async (tenantId, input) => {
            auditPayload = { tenantId, ...input }
            return { id: input.id, status: input.status }
        }
        rpc.reviewPublicList = async (tenantId, spuId, limit) => {
            publicArgs = { tenantId, spuId, limit }
            return []
        }
        const routes = buildRoutes(rpc)
        const audit = routes.find((item) => item.path === PRODUCT_PATHS.reviewsAudit)
        const pub = routes.find((item) => item.path === PRODUCT_PATHS.publicReviewsList)
        if (audit === undefined || pub === undefined) throw new Error('缺少评价路由')
        const audited = await audit.handler(makeCtx(JSON.stringify({ id: 5, status: 1, auditBy: 'forged' })))
        expect(audited.status).toBe(200)
        expect(auditPayload).toEqual({ tenantId: 1, id: 5, status: 1, auditBy: 'uid-staff' })
        const listed = await pub.handler(makeCtx(JSON.stringify({ spuId: 12, limit: 10 })))
        expect(listed.status).toBe(200)
        expect(publicArgs).toEqual({ tenantId: 1, spuId: 12, limit: 10 })
        await expect(audit.handler(makeCtx('{"id":0,"status":1}'))).rejects.toMatchObject({ status: 400 })
    })

    it('Web 评价审核页、服务与菜单种子齐备且按 product:update 控制写操作', () => {
        const meta = read('modules/mall/product/pages/reviews/Reviews.page.ts')
        const page = read('modules/mall/product/pages/reviews/ReviewsPage.tsx')
        const service = read('modules/mall/product/services/review.service.ts')
        const seed = read('modules/mall/product/database/seeds/0004_review_menu_seed.sql')
        expect(meta).toContain('ProductPermission.READ')
        expect(meta).toContain('isMenu: true')
        expect(page).toContain('PermissionCode.PRODUCT_UPDATE')
        expect(page).toContain('reviewService.auditReview')
        expect(service).toContain("'/reviews/audit'")
        expect(service).toContain("'/reviews/stats'")
        expect(seed).toContain("('/product/reviews', 'permission', 'product:read')")
        expect(seed).toContain("('/product/reviews', 'groupKey', 'product')")
    })
})
