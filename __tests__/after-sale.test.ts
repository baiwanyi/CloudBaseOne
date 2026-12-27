/**
 * 商城 6.3 售后最小集测试：校验 0044/0045 迁移同步、双人分离与三账本回退约束及云函数路由透传。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：申请人与审批人不得同账号；申请与审核身份由会话推导；售后通过时原路退款并回退三条账本。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { OrderRpc } from '../cloudfunctions/order/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { createOrderScope, type OrderScope } from '../cloudfunctions/order/middleware'
import { OrderEndpoint, type AfterSaleAuditResult, type AfterSaleSubmitResult } from '../cloudfunctions/order/order.contracts'
import { buildRoutes } from '../cloudfunctions/order/routes'
import { afterSaleAuditSchema, afterSaleListSchema, afterSaleSubmitSchema } from '../cloudfunctions/order/routes/fields'
import { ORDER_PATHS } from '../cloudfunctions/order/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = new Date('2026-12-26T00:00:00Z')

function makeCtx(rawBody: string): RouteContext<OrderScope> {
    const scope = createOrderScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-staff'
    return {
        request: {
            method: 'POST',
            rawPath: '/after-sale/submit',
            path: '/after-sale/submit',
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

describe('商城 6.3 售后数据模型与 RPC', () => {
    it('0044 与 0095 逐字同步，售后单唯一键、双人分离与 RLS 完整', () => {
        const sql = read('modules/mall/order/database/schema/0044_aftersale_domain.sql')
        expect(sql).toBe(read('modules/mall/order/database/migrations/0095_aftersale_domain.sql'))
        expect(sql).toContain('ALTER TABLE cbos.orders ADD COLUMN IF NOT EXISTS customer_id BIGINT NULL')
        expect(sql).toContain('CREATE TABLE IF NOT EXISTS cbos.after_sale_order')
        expect(sql).toContain('CONSTRAINT uq_after_sale_order UNIQUE (tenant_id, order_id, type)')
        expect(sql).toContain("CONSTRAINT ck_after_sale_type CHECK (type IN ('REFUND_ONLY', 'RETURN_REFUND'))")
        expect(sql).toContain('CONSTRAINT ck_after_sale_separation CHECK (audit_by IS NULL OR audit_by <> submit_by)')
        expect(sql).toContain('ALTER TABLE cbos.after_sale_order FORCE ROW LEVEL SECURITY')
        for (const signature of [
            'order_create(bigint, jsonb)',
            'after_sale_submit(bigint, jsonb)',
            'after_sale_audit(bigint, jsonb)',
        ]) {
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
    })

    it('售后审核复用支付原路退款并幂等回退三条会员账本', () => {
        const sql = read('modules/mall/order/database/schema/0044_aftersale_domain.sql')
        expect(sql).toContain('public.payment_refund_apply(p_tenant_id')
        expect(sql).toContain('public.payment_refund_audit(p_tenant_id')
        expect(sql).toContain("'REFUND_REVERSE', -v_growth_used")
        expect(sql).toContain("'REFUND_REVERSE', v_point_used")
        expect(sql).toContain("'REVERSE', v_wallet_used")
        expect(sql).toContain('audit_diff_json = jsonb_build_object(')
        expect(sql).not.toContain("SELECT -COALESCE(SUM(l.change_amount), 0) INTO v_growth_used")
    })

    it('0045 与 0096 逐字同步，审核队列按租户状态分页且仅授 service_role', () => {
        const sql = read('modules/mall/order/database/schema/0045_aftersale_list.sql')
        expect(sql).toBe(read('modules/mall/order/database/migrations/0096_aftersale_list.sql'))
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.after_sale_list(p_tenant_id bigint, p_query jsonb)')
        expect(sql).toContain('WHERE a.tenant_id = p_tenant_id')
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.after_sale_list(bigint, jsonb) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.after_sale_list(bigint, jsonb) TO service_role;')
    })
})

describe('售后接口校验与路由', () => {
    it('入参 schema 校验类型、原因与审核字段', () => {
        expect(
            afterSaleSubmitSchema.safeParse({
                orderId: 1,
                customerId: 2,
                type: 'REFUND_ONLY',
                reason: '商品破损',
            }).success,
        ).toBe(true)
        expect(
            afterSaleSubmitSchema.safeParse({
                orderId: 1,
                customerId: 2,
                type: 'REPLACE',
                reason: '商品破损',
            }).success,
        ).toBe(false)
        expect(afterSaleListSchema.safeParse({ status: 1 }).success).toBe(true)
        expect(afterSaleListSchema.safeParse({ status: 9 }).success).toBe(false)
        expect(afterSaleAuditSchema.safeParse({ id: 1, approved: true }).success).toBe(true)
        expect(afterSaleAuditSchema.safeParse({ id: 0, approved: true }).success).toBe(false)
    })

    it('契约端点与路由装配一致，读写守卫完整', () => {
        expect(OrderEndpoint.AFTER_SALE_LIST).toBe(`/order${ORDER_PATHS.afterSaleList}`)
        expect(OrderEndpoint.AFTER_SALE_SUBMIT).toBe(`/order${ORDER_PATHS.afterSaleSubmit}`)
        expect(OrderEndpoint.AFTER_SALE_AUDIT).toBe(`/order${ORDER_PATHS.afterSaleAudit}`)
        const routes = buildRoutes({} as OrderRpc)
        expect(routes).toHaveLength(24)
        for (const [path, guards] of [
            [ORDER_PATHS.afterSaleList, 5],
            [ORDER_PATHS.afterSaleSubmit, 5],
            [ORDER_PATHS.afterSaleAudit, 5],
        ] as const) {
            const route = routes.find((item) => item.path === path)
            expect(route).toBeDefined()
            expect(route?.method).toBe('POST')
            expect(route?.guards?.length).toBe(guards)
        }
    })

    it('申请与审核身份取会话 uid，请求体伪造 submitBy/auditBy 被忽略', async () => {
        const rpc = {} as OrderRpc
        let submitPayload: unknown = null
        let auditPayload: unknown = null
        rpc.afterSaleSubmit = async (_tenantId, payload) => {
            submitPayload = payload
            const result: AfterSaleSubmitResult = {
                id: 7,
                orderId: payload.orderId,
                type: payload.type,
                status: 0,
                isIdempotent: false,
            }
            return result
        }
        rpc.afterSaleAudit = async (_tenantId, payload) => {
            auditPayload = payload
            const result: AfterSaleAuditResult = { id: payload.id, status: payload.approved ? 1 : 2, isIdempotent: false }
            return result
        }
        const routes = buildRoutes(rpc)
        const submit = routes.find((item) => item.path === ORDER_PATHS.afterSaleSubmit)
        const audit = routes.find((item) => item.path === ORDER_PATHS.afterSaleAudit)
        if (submit === undefined || audit === undefined) throw new Error('缺少售后路由')
        const submitResult = await submit.handler(
            makeCtx(
                JSON.stringify({
                    orderId: 9,
                    customerId: 3,
                    type: 'RETURN_REFUND',
                    reason: '退货退款',
                    submitBy: 'forged',
                }),
            ),
        )
        expect(submitResult.status).toBe(200)
        expect(submitPayload).toEqual({
            orderId: 9,
            customerId: 3,
            type: 'RETURN_REFUND',
            reason: '退货退款',
            submitBy: 'uid-staff',
        })
        const auditResult = await audit.handler(
            makeCtx(JSON.stringify({ id: 7, approved: true, auditBy: 'forged' })),
        )
        expect(auditResult.status).toBe(200)
        expect(auditPayload).toEqual({ id: 7, approved: true, auditBy: 'uid-staff' })
        await expect(submit.handler(makeCtx('{"orderId":0}'))).rejects.toMatchObject({ status: 400 })
    })

    it('Web 审核队列页面、服务与菜单种子齐备且按 order:update 控制写操作', () => {
        const meta = read('modules/mall/order/pages/after-sale/AfterSale.page.ts')
        const page = read('modules/mall/order/pages/after-sale/AfterSalePage.tsx')
        const service = read('modules/mall/order/services/order.service.ts')
        const seed = read('modules/mall/order/database/seeds/0008_aftersale_menu_seed.sql')
        expect(meta).toContain("permission: OrderPermission.READ")
        expect(meta).toContain('isMenu: true')
        expect(page).toContain('PermissionCode.ORDER_UPDATE')
        expect(page).toContain('orderService.auditAfterSale')
        expect(page).toContain('auditDiffJson')
        expect(service).toContain("'/after-sale/list'")
        expect(service).toContain("'/after-sale/audit'")
        expect(seed).toContain("('/order/after-sale', 'permission', 'order:read')")
        expect(seed).toContain("('/order/after-sale', 'groupKey', 'order')")
    })
})
