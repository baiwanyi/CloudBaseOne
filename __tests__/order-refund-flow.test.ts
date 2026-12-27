/**
 * 订单退款联动、发货幂等与导出审计测试：校验最终态 SQL、迁移一致性与路由/处理器行为。
 * 复用约定：读取 schema 与 0060 迁移做一致性断言；处理器以内存 RPC 桩驱动，不连数据库。
 * 关键约束：订单白名单统一经 5 退款中走 6 已退款并允许 5→2/3/4 回退；发货幂等；导出写审计且不含收货信息。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { OrderRpc } from '../cloudfunctions/order/lib/rpc'
import type { OrderScope } from '../cloudfunctions/order/middleware/context'
import type { OrderExportItem } from '../cloudfunctions/order/order.contracts'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { createOrderScope } from '../cloudfunctions/order/middleware/context'
import { ORDER_STATUS_LABELS } from '../cloudfunctions/order/order.types'
import { buildRoutes as buildOrderRoutes } from '../cloudfunctions/order/routes'
import { ORDER_PATHS } from '../cloudfunctions/order/routes/shared'
import { ORDER_ACTIONS, buildOrdersCsv } from '../modules/mall/order/pages/orders/Orders.types'

const NOW = 1_800_000_000_000

const read = (path: string): string =>
    readFileSync(resolve(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')

function extractFunction(schema: string, name: string): string {
    const matched = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}[\\s\\S]*?\\n\\$\\$;`).exec(schema)
    if (matched === null) throw new Error(`缺少函数定义：${name}`)
    return matched[0]
}

function makeRequest(rawBody: string): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/orders/list',
        path: '/orders/list',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function makeCtx(rawBody: string): RouteContext<OrderScope> {
    const scope = createOrderScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return { request: makeRequest(rawBody), scope, params: {} }
}

describe('订单退款联动与迁移一致性', () => {
    it('0060 迁移重放最终态六个函数并与 schema 保持一致', () => {
        const orderRpc = read('modules/mall/order/database/schema/0016_order_rpc.sql')
        const paymentRpc = read('modules/mall/payment/database/schema/0002_payment_rpc.sql')
        const migration = read('modules/mall/order/database/migrations/0060_order_refund_flow.sql')
        for (const name of ['payment_refund_apply', 'payment_refund_audit', 'payment_refund_callback_apply']) {
            expect(migration).toContain(extractFunction(paymentRpc, name))
        }
        for (const name of ['order_ship', 'order_export']) {
            expect(migration).toContain(extractFunction(orderRpc, name))
        }
        expect(migration).toContain('ALTER TABLE cbos.refund ADD COLUMN IF NOT EXISTS from_status SMALLINT NULL;')
        expect(migration).toContain('ck_refund_from_status')
        expect(migration).toContain('CREATE TABLE IF NOT EXISTS cbos.order_export_log')
        expect(migration).toContain('ALTER TABLE cbos.order_export_log FORCE ROW LEVEL SECURITY')
        expect(migration).toContain('CREATE POLICY tenant_isolation ON cbos.order_export_log')
        expect(migration).toContain('REVOKE ALL ON FUNCTION public.order_ship (bigint, bigint) FROM PUBLIC;')
        expect(migration).toContain('GRANT EXECUTE ON FUNCTION public.order_export (bigint, jsonb, text) TO service_role;')
    })

    it('订单白名单统一经退款中流转并支持拒绝回退，去掉了直达已退款', () => {
        const orderRpc = read('modules/mall/order/database/schema/0016_order_rpc.sql')
        expect(orderRpc).toContain("OR (v_order.status = 2 AND p_status IN (3, 5))")
        expect(orderRpc).toContain("OR (v_order.status = 3 AND p_status IN (4, 5))")
        expect(orderRpc).toContain("OR (v_order.status = 4 AND p_status = 5)")
        expect(orderRpc).toContain("OR (v_order.status = 5 AND p_status IN (2, 3, 4, 6))")
        expect(orderRpc).not.toContain("p_status IN (3, 5, 6)")
        expect(orderRpc).not.toContain("OR (v_order.status = 4 AND p_status IN (5, 6))")
    })

    it('退款申请推进订单至 5 并固化 from_status，拒绝/部分退款回退、全额退款进入 6', () => {
        const paymentRpc = read('modules/mall/payment/database/schema/0002_payment_rpc.sql')
        const apply = extractFunction(paymentRpc, 'payment_refund_apply')
        expect(apply).toContain('public.order_transition(p_tenant_id, v_payment.order_id, 5, NULL)')
        expect(apply).toContain("order_id, from_status, payment_id, refund_no")
        expect(apply).toContain('已超过售后申请期限')
        expect(apply).toContain('订单存在处理中的退款申请')

        const audit = extractFunction(paymentRpc, 'payment_refund_audit')
        expect(audit).toContain('IF NOT v_approved AND v_refund.from_status IS NOT NULL THEN')
        expect(audit).toContain('public.order_transition(p_tenant_id, v_refund.order_id, v_refund.from_status, NULL)')

        const callback = extractFunction(paymentRpc, 'payment_refund_callback_apply')
        expect(callback).toContain("public.order_transition(p_tenant_id, v_payment.order_id, 6, '全额退款成功')")
        expect(callback).toContain('ELSIF v_refund.from_status IS NOT NULL THEN')
        expect(callback).toContain('public.order_transition(p_tenant_id, v_payment.order_id, v_refund.from_status, NULL)')

        const payDomain = read('modules/mall/payment/database/schema/0001_payment_domain.sql')
        expect(payDomain).toMatch(/from_status\s+SMALLINT NULL/u)
        expect(payDomain).toContain('ck_refund_from_status')
    })

    it('发货幂等分支与导出审计只存筛选摘要不存关键词原文', () => {
        const orderRpc = read('modules/mall/order/database/schema/0016_order_rpc.sql')
        const ship = extractFunction(orderRpc, 'order_ship')
        expect(ship).toContain('v_order.status = 3 AND v_order.shipped_at IS NOT NULL')
        expect(ship).toContain("'isIdempotent', true")
        expect(ship).toContain("AND o.status = 2")
        const exportFn = extractFunction(orderRpc, 'order_export')
        expect(exportFn).toContain('INSERT INTO cbos.order_export_log')
        expect(exportFn).toContain("'hasKeyword', v_keyword <> ''")
        expect(exportFn).not.toContain("'keyword', v_keyword")
        expect(exportFn).not.toContain('receiver_phone')
        const domain = read('modules/mall/order/database/schema/0015_order_domain.sql')
        expect(domain).toContain("'order_export_log'")
    })
})

describe('订单发货与导出路由处理器', () => {
    it('新增 ship 与 export 端点，分别按写/读守卫装配', () => {
        const routes = buildOrderRoutes({} as OrderRpc)
        expect(routes).toHaveLength(24)
        const shipRoute = routes.find((item) => item.path === ORDER_PATHS.ordersShip)
        const exportRoute = routes.find((item) => item.path === ORDER_PATHS.ordersExport)
        if (shipRoute === undefined || exportRoute === undefined) throw new Error('缺少发货或导出路由')
        expect(shipRoute.method).toBe('POST')
        expect(exportRoute.method).toBe('POST')
        expect(shipRoute.guards?.length).toBe(5)
        expect(exportRoute.guards?.length).toBe(5)
    })

    it('发货透传身份租户并忽略请求体 tenantId，导出透传筛选与操作人', async () => {
        const rpc = {} as OrderRpc
        let shipCaptured: unknown = null
        let exportCaptured: unknown = null
        rpc.orderShip = async (tenantId, orderId) => {
            shipCaptured = { tenantId, orderId }
            return { id: orderId, status: 3, shippedAt: '2026-12-26T00:00:00Z', isIdempotent: false }
        }
        rpc.orderExport = async (tenantId, query, operator) => {
            exportCaptured = { tenantId, query, operator }
            return { items: [], total: 0, exportedAt: '2026-12-26T00:00:00Z' }
        }
        const routes = buildOrderRoutes(rpc)
        const shipRoute = routes.find((item) => item.path === ORDER_PATHS.ordersShip)
        const exportRoute = routes.find((item) => item.path === ORDER_PATHS.ordersExport)
        if (shipRoute === undefined || exportRoute === undefined) throw new Error('缺少发货或导出路由')

        const shipped = await shipRoute.handler(makeCtx(JSON.stringify({ id: 5, tenantId: 9 })))
        expect(shipped.status).toBe(200)
        expect(shipCaptured).toEqual({ tenantId: 1, orderId: 5 })

        const exported = await exportRoute.handler(
            makeCtx(JSON.stringify({ status: 2, agentId: 3, keyword: '张', page: 1, tenantId: 9 })),
        )
        expect(exported.status).toBe(200)
        expect(exportCaptured).toEqual({
            tenantId: 1,
            query: { status: 2, agentId: 3, keyword: '张' },
            operator: 'uid-1',
        })
        await expect(exportRoute.handler(makeCtx('{"status":9}'))).rejects.toMatchObject({ status: 400 })
        await expect(shipRoute.handler(makeCtx('{"id":0}'))).rejects.toMatchObject({ status: 400 })
    })
})

describe('订单导出 CSV 与动作白名单', () => {
    it('CSV 生成表头与脱敏摘要行，转义逗号且不包含收货信息', () => {
        const row: OrderExportItem = {
            id: 1,
            orderNo: 'O,1',
            channel: 'MALL',
            sceneId: 2,
            agentId: null,
            goodsAmountCents: 890,
            freightFeeCents: 100,
            totalAmountCents: 990,
            paidAmountCents: 990,
            status: 2,
            itemCount: 1,
            paidAt: '2026-12-26T00:00:00Z',
            shippedAt: null,
            finishedAt: null,
            createdAt: '2026-12-26T00:00:00Z',
        }
        const csv = buildOrdersCsv([row])
        const lines = csv.split('\n')
        expect(lines[0]).toBe('订单号,来源,状态,商品金额(元),运费(元),订单总额(元),实付金额(元),场景ID,代理商ID,创建时间,支付时间')
        expect(lines[1]).toBe(
            `"O,1",商城,${ORDER_STATUS_LABELS[2]},8.90,1.00,9.90,9.90,2,,2026-12-26T00:00:00Z,2026-12-26T00:00:00Z`,
        )
        expect(csv).not.toContain('receiver')
    })

    it('前端动作白名单不再提供直接流转到退款中或已退款', () => {
        expect(ORDER_ACTIONS[1].map((item) => item.status)).toEqual([2, 7])
        expect(ORDER_ACTIONS[2]).toEqual([])
        expect(ORDER_ACTIONS[3].map((item) => item.status)).toEqual([4])
        expect(ORDER_ACTIONS[4]).toEqual([])
        expect(ORDER_ACTIONS[5]).toEqual([])
    })
})
