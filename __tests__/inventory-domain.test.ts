/**
 * 库存域底座测试：校验 0017/0018 与迁移逐字同步、门店与库存表 RLS/幂等索引、RPC 授权与关键保护分支。
 * 复用约定：直接读取 schema 与 migration 文件做静态一致性断言，不连接数据库。
 * 关键约束：库存按 sku+store 唯一并启用 FORCE RLS；扣减/回补/入库/预警/配方 RPC 撤销 PUBLIC 仅授 service_role。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const DOMAIN_SCHEMA = 'modules/mall/inventory/database/schema/0017_inventory_domain.sql'
const DOMAIN_MIGRATION = 'modules/mall/inventory/database/migrations/0063_inventory_domain.sql'
const RPC_SCHEMA = 'modules/mall/inventory/database/schema/0018_inventory_stock_rpc.sql'
const RPC_MIGRATION = 'modules/mall/inventory/database/migrations/0064_inventory_stock_rpc.sql'

const RPC_SIGNATURES = [
    '_inventory_resolve_store_id(bigint, bigint)',
    'inventory_store_list(bigint)',
    'inventory_stock_get(bigint, bigint, bigint)',
    'inventory_stock_inbound(bigint, bigint, bigint, integer, bigint, text, text)',
    'inventory_stock_adjust(bigint, bigint, bigint, integer, text, text)',
    'inventory_stock_deduct(bigint, bigint, bigint, integer, text, text)',
    'inventory_stock_restore(bigint, bigint, bigint, integer, text, text, text)',
    'inventory_stock_rollback(bigint, text, text)',
    'inventory_stock_logs(bigint, jsonb)',
    'inventory_stock_alerts(bigint, jsonb)',
]

describe('库存域 SQL', () => {
    it('schema 与 migration 两套文件逐字同步，SKU 字段迁移同步 schema', () => {
        expect(read(DOMAIN_SCHEMA)).toBe(read(DOMAIN_MIGRATION))
        expect(read(RPC_SCHEMA)).toBe(read(RPC_MIGRATION))
        const skuSchema = read('modules/mall/product/database/schema/0007_product_domain.sql')
        const skuMigration = read('modules/mall/inventory/database/migrations/0062_inventory_sku_fields.sql')
        for (const column of ['item_type', 'use_recipe', 'unit']) {
            expect(skuSchema).toContain(column)
            expect(skuMigration).toContain(`ADD COLUMN IF NOT EXISTS ${column}`)
        }
        expect(skuSchema).toContain('ck_product_skus_item_type')
        expect(skuSchema).toContain('ck_product_skus_use_recipe')
        expect(skuMigration).toContain('ck_product_skus_item_type')
        expect(skuMigration).toContain('ck_product_skus_use_recipe')
    })

    it('六张库存域表启用 FORCE RLS 且具备唯一/幂等索引', () => {
        const domain = read(DOMAIN_SCHEMA)
        for (const table of ['store', 'sku_store_stock', 'stock_log', 'stock_inbound', 'stock_alert', 'recipe']) {
            expect(domain).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table} (`)
            expect(domain).toContain(`'${table}'`)
        }
        expect(domain).toContain('FORCE ROW LEVEL SECURITY')
        expect(domain).toContain("current_setting(''app.current_tenant'', true)::bigint")
        expect(domain).toContain('uq_sku_store_stock UNIQUE (tenant_id, store_id, sku_id)')
        expect(domain).toContain('uq_stock_log_ref ON cbos.stock_log (tenant_id, ref_id, type, sku_id) WHERE ref_id IS NOT NULL')
        expect(domain).toContain("uq_stock_alert_open ON cbos.stock_alert (tenant_id, store_id, sku_id) WHERE status = 'OPEN'")
        expect(domain).toContain('uq_recipe_item UNIQUE (tenant_id, product_sku_id, material_sku_id, version)')
        expect(domain).toContain('ck_stock_log_type')
        expect(domain).toContain('ck_recipe_self')
        expect(read('modules/mall/inventory/database/seeds/0008_inventory_default_store.sql')).toContain(
            'ON CONFLICT (tenant_id, code) DO NOTHING',
        )
    })

    it('RPC 撤销 PUBLIC 仅授 service_role，具备库存储 CAS、幂等、移动加权与预警保护分支', () => {
        const rpc = read(RPC_SCHEMA)
        for (const signature of RPC_SIGNATURES) {
            const spaced = signature.replace('(', ' (')
            expect(rpc).toContain(`REVOKE ALL ON FUNCTION public.${spaced} FROM PUBLIC;`)
            expect(rpc).toContain(`GRANT EXECUTE ON FUNCTION public.${spaced} TO service_role;`)
        }
        expect(rpc).toContain('FOR UPDATE')
        expect(rpc).toContain("'STORE_NOT_FOUND'")
        expect(rpc).toContain("'SKU_NOT_FOUND'")
        expect(rpc).toContain("'INSUFFICIENT_STOCK'")
        expect(rpc).toContain("'INVALID_COST'")
        expect(rpc).toContain("'INBOUND'")
        expect(rpc).toContain("round(")
        expect(rpc).toContain("'STOCKTAKE_DIFF'")
        expect(rpc).toContain("'REASON_REQUIRED'")
        expect(rpc).toContain("'SALE_DEDUCT'")
        expect(rpc).toContain("'REFUND_RESTORE'")
        expect(rpc).toContain("'CANCEL_RESTORE'")
        expect(rpc).toContain("ON CONFLICT (tenant_id, store_id, sku_id) WHERE status = 'OPEN' DO NOTHING")
        expect(rpc).toContain('未找到关联的出库记录')
        expect(rpc).toContain("'isIdempotent'")
    })
})
