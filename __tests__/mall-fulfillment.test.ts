/**
 * 商城 6.2 express 履约与订单渠道维度测试：校验 0043/0094 同步、签收联动与订单查询/导出白名单。
 * 复用约定：SQL 静态断言与导出 CSV 纯函数验证，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：签收仅推进 MALL 已发货订单至已完成；列表与导出不返回地址快照。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { OrderExportItem } from '../cloudfunctions/order/order.contracts'
import { orderExportSchema, orderListSchema } from '../cloudfunctions/order/routes/fields'
import { ORDER_CHANNEL_LABELS, buildOrdersCsv } from '../modules/mall/order/pages/orders/Orders.types'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const EXPORT_ROW: OrderExportItem = {
    id: 1,
    orderNo: 'M100',
    channel: 'MALL',
    sceneId: null,
    agentId: null,
    goodsAmountCents: 1200,
    freightFeeCents: 300,
    totalAmountCents: 1500,
    paidAmountCents: 1500,
    status: 3,
    itemCount: 1,
    paidAt: '2026-12-26T00:00:00Z',
    shippedAt: '2026-12-26T01:00:00Z',
    finishedAt: null,
    createdAt: '2026-12-26T00:00:00Z',
}

describe('商城 6.2 履约迁移', () => {
    it('0043 与 0094 逐字同步，四个重写函数仅授 service_role', () => {
        const sql = read('modules/mall/mall/database/schema/0043_mall_fulfillment.sql')
        expect(sql).toBe(read('modules/mall/mall/database/migrations/0094_mall_fulfillment.sql'))
        for (const signature of [
            'logistics_callback_apply(text, text, text, text, jsonb, text)',
            'order_list(bigint, jsonb)',
            'order_get(bigint, bigint)',
            'order_export(bigint, jsonb, text)',
        ]) {
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
        expect(sql).toContain('SET search_path = pg_catalog, cbos')
    })

    it('签收回调仅推进 MALL 已发货订单，并保留事件幂等与轨迹合并', () => {
        const sql = read('modules/mall/mall/database/schema/0043_mall_fulfillment.sql')
        expect(sql).toContain("ON CONFLICT (tenant_id, delivery_id, event_id) DO NOTHING")
        expect(sql).toContain("v_status IN ('DELIVERED', 'FINISHED')")
        expect(sql).toContain("o.channel = 'MALL' AND o.status = 3")
        expect(sql).toContain("public.order_transition(v_row.tenant_id, v_row.order_id, 4, '物流签收完成')")
        expect(sql).toContain('d.tracking_json || p_tracking')
        expect(sql).toContain('orderTransitionError')
    })

    it('订单列表与导出按渠道筛选且不返回地址快照，详情返回轨迹', () => {
        const sql = read('modules/mall/mall/database/schema/0043_mall_fulfillment.sql')
        expect(sql).toContain("v_channel NOT IN ('POS', 'DELIVERY', 'MALL')")
        expect(sql).toContain('(v_channel IS NULL OR o.channel = v_channel)')
        expect(sql).toContain("'addressSnapshot', o.address_snapshot")
        expect(sql).toContain("'trackingJson', d.tracking_json")
        const listStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.order_list')
        const getStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.order_get')
        const listSql = sql.slice(listStart, getStart)
        expect(listSql).not.toContain('addressSnapshot')
    })
})

describe('订单渠道筛选与报表维度', () => {
    it('列表与导出接口接受渠道白名单并拒绝非法值', () => {
        expect(orderListSchema.safeParse({ channel: 'MALL' }).success).toBe(true)
        expect(orderExportSchema.safeParse({ channel: 'POS' }).success).toBe(true)
        expect(orderListSchema.safeParse({ channel: 'UNKNOWN' }).success).toBe(false)
        expect(orderExportSchema.safeParse({ channel: 'UNKNOWN' }).success).toBe(false)
    })

    it('导出 CSV 包含来源与商品金额、运费维度且不含收货信息', () => {
        expect(ORDER_CHANNEL_LABELS.MALL).toBe('商城')
        const csv = buildOrdersCsv([EXPORT_ROW])
        const lines = csv.split('\n')
        expect(lines[0]).toBe('订单号,来源,状态,商品金额(元),运费(元),订单总额(元),实付金额(元),场景ID,代理商ID,创建时间,支付时间')
        expect(lines[1]).toBe('M100,商城,已发货,12.00,3.00,15.00,15.00,,,2026-12-26T00:00:00Z,2026-12-26T00:00:00Z')
        expect(csv).not.toContain('addressSnapshot')
        expect(csv).not.toContain('receiver')
    })

    it('Web 订单管理支持渠道筛选、商城金额拆分与浏览器原生凭证打印', () => {
        const query = read('modules/mall/order/pages/orders/hook/useOrdersQuery.ts')
        const table = read('modules/mall/order/pages/orders/layout/OrdersTable.tsx')
        const page = read('modules/mall/order/pages/orders/OrdersPage.tsx')
        const dialog = read('modules/mall/order/pages/orders/layout/OrderDetailDialog.tsx')
        const css = read('apps/src/globals.css')
        expect(query).toContain('channelFilter')
        expect(query).toContain('channel: channelFilter')
        expect(table).toContain('ORDER_CHANNEL_LABELS')
        expect(table).toContain('onChannelFilterChange')
        expect(page).toContain('channel: channelFilter')
        expect(dialog).toContain('打印商城凭证')
        expect(dialog).toContain('window.print()')
        expect(dialog).toContain('mall-order-receipt')
        expect(css).toContain('@media print')
        expect(css).toContain('.mall-order-receipt')
    })
})
