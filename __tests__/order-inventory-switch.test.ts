/**
 * 订单库存切换测试：校验 0066 迁移与订单 schema 一致、订单扣减/回滚改走库存域并固化门店归因。
 * 复用约定：读取 schema、迁移与契约文件做静态断言，不连接数据库。
 * 关键约束：order_create 聚合 SKU/配方物料后调用 inventory_stock_deduct；order_transition 回滚区分取消/退款类型。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string =>
    readFileSync(resolve(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')

function fn(schema: string, name: string): string {
    const matched = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}[\\s\\S]*?\\n\\$\\$;`).exec(schema)
    if (matched === null) throw new Error(`缺少函数定义：${name}`)
    return matched[0]
}

describe('订单与库存域切换', () => {
    it('0066 迁移与 schema 四函数一致并补齐 store_id', () => {
        const schema = read('modules/mall/order/database/schema/0016_order_rpc.sql')
        const migration = read('modules/mall/order/database/migrations/0066_order_inventory_switch.sql')
        for (const name of ['order_create', 'order_list', 'order_get', 'order_transition']) {
            expect(migration).toContain(fn(schema, name))
        }
        expect(migration).toContain('ADD COLUMN IF NOT EXISTS store_id BIGINT NULL')
        expect(read('modules/mall/order/database/schema/0015_order_domain.sql')).toContain('idx_orders_store')
    })

    it('订单创建、回滚改走库存域并输出 storeId', () => {
        const schema = read('modules/mall/order/database/schema/0016_order_rpc.sql')
        const create = fn(schema, 'order_create')
        expect(create).toContain('public._inventory_resolve_store_id')
        expect(create).toContain('inventory_stock_deduct')
        expect(create).toContain('jsonb_set(v_demand')
        expect(create).toContain('v_recipe_row.quantity * v_quantity')
        expect(create).not.toContain('product_stock_deduct')
        expect(fn(schema, 'order_list')).toContain("'storeId', o.store_id")
        expect(fn(schema, 'order_get')).toContain("'storeId', o.store_id")
        const transition = fn(schema, 'order_transition')
        expect(transition).toContain('inventory_stock_rollback')
        expect(transition).toContain('CANCEL_RESTORE')
        expect(transition).toContain('REFUND_RESTORE')
        expect(transition).not.toContain('product_stock_rollback')
        const contract = read('cloudfunctions/order/order.contracts.ts')
        expect(contract).toContain('storeId: number | null')
        expect(contract).toContain('storeId?: number | null')
    })
})
