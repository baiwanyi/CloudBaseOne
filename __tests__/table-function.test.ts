/**
 * 桌台点单测试：校验 0077/0078 同步、开台加菜合单清台约束与 Web 桌台页。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：桌台订单复用 orders(channel='POS') 七态；未结算禁止清台，合单仅同桌台待付款订单。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { OrderRpc } from '../cloudfunctions/order/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { createOrderScope, type OrderScope } from '../cloudfunctions/order/middleware'
import { OrderEndpoint } from '../cloudfunctions/order/order.contracts'
import { buildRoutes } from '../cloudfunctions/order/routes'
import { tableAddItemsSchema, tableOpenSchema, tableUpsertSchema } from '../cloudfunctions/order/routes/fields'
import { ORDER_PATHS } from '../cloudfunctions/order/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<OrderScope> {
    const scope = createOrderScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/tables/open',
            path: '/tables/open',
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

describe('桌台点单数据模型', () => {
    it('0077/0128 与 0078/0129 逐字同步，桌台表 FORCE RLS 与清台守卫完整', () => {
        const domain = read('modules/mall/order/database/schema/0077_table_domain.sql')
        const rpc = read('modules/mall/order/database/schema/0078_table_rpc.sql')
        expect(domain).toBe(read('modules/mall/order/database/migrations/0128_table_domain.sql'))
        expect(rpc).toBe(read('modules/mall/order/database/migrations/0129_table_rpc.sql'))
        expect(domain).toContain('ALTER TABLE cbos.orders ADD COLUMN IF NOT EXISTS table_id BIGINT NULL')
        expect(domain).toContain('CONSTRAINT uq_store_table UNIQUE (tenant_id, store_id, code)')
        expect(domain).toContain("EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl)")
        expect(rpc).toContain("v_order_status IN (1, 5)")
        expect(rpc).toContain("v_main.table_id IS DISTINCT FROM v_child.table_id")
        expect(rpc).toContain('public.inventory_stock_deduct(')
    })
})

describe('桌台点单接口与页面', () => {
    it('字段校验拒绝非法桌台编号、开台与加菜入参', () => {
        expect(tableUpsertSchema.safeParse({ storeId: 1, code: 'T01', name: '一桌' }).success).toBe(true)
        expect(tableUpsertSchema.safeParse({ storeId: 1, code: 'A B', name: '一桌' }).success).toBe(false)
        expect(tableOpenSchema.safeParse({ tableId: 1, orderNo: 'T1' }).success).toBe(true)
        expect(tableOpenSchema.safeParse({ tableId: 0, orderNo: 'T1' }).success).toBe(false)
        expect(tableAddItemsSchema.safeParse({ orderId: 1, items: [] }).success).toBe(false)
    })

    it('契约端点与装配路径一致，总路由 24 条且五段守卫', () => {
        expect(OrderEndpoint.TABLES_OPEN).toBe(`/order${ORDER_PATHS.tablesOpen}`)
        expect(OrderEndpoint.TABLES_CLEAR).toBe(`/order${ORDER_PATHS.tablesClear}`)
        const routes = buildRoutes({} as OrderRpc)
        expect(routes).toHaveLength(24)
        for (const path of Object.values(ORDER_PATHS).filter((item) => item.startsWith('/tables/'))) {
            expect(routes.find((item) => item.path === path)?.guards?.length).toBe(5)
        }
    })

    it('开台与清台处理器透传租户和参数，非法入参归一为 400', async () => {
        const rpc = {} as OrderRpc
        let opened: unknown = null
        let cleared: number | null = null
        rpc.tableOpen = async (tenantId, input) => {
            opened = { tenantId, ...input }
            return { orderId: 9, isIdempotent: false }
        }
        rpc.tableClear = async (tenantId, tableId) => {
            cleared = tenantId + tableId * 1000
            return { status: 0 }
        }
        const routes = buildRoutes(rpc)
        const open = routes.find((item) => item.path === ORDER_PATHS.tablesOpen)
        const clear = routes.find((item) => item.path === ORDER_PATHS.tablesClear)
        if (open === undefined || clear === undefined) throw new Error('缺少桌台路由')
        const first = await open.handler(makeCtx(JSON.stringify({ tableId: 3, orderNo: 'T100', reserveSlot: '18:00' })))
        expect(first.status).toBe(200)
        expect(opened).toEqual({ tenantId: 1, tableId: 3, orderNo: 'T100', reserveSlot: '18:00' })
        const second = await clear.handler(makeCtx(JSON.stringify({ tableId: 3 })))
        expect(second.status).toBe(200)
        expect(cleared).toBe(3001)
        await expect(clear.handler(makeCtx('{"tableId":0}'))).rejects.toMatchObject({ status: 400 })
    })

    it('Web 桌台页、服务与菜单种子齐备且按 order:update 授权', () => {
        const meta = read('modules/mall/order/pages/tables/Tables.page.ts')
        const page = read('modules/mall/order/pages/tables/TablesPage.tsx')
        const service = read('modules/mall/order/services/table.service.ts')
        const seed = read('modules/mall/order/database/seeds/0010_table_menu_seed.sql')
        expect(meta).toContain('OrderPermission.UPDATE')
        expect(page).toContain('tableService.open')
        expect(page).toContain('tableService.clear')
        expect(service).toContain("'/tables/add-items'")
        expect(seed).toContain("('/order/tables', 'permission', 'order:update')")
    })
})
