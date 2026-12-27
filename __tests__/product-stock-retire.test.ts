/**
 * 旧商品库存下线测试：校验商品 schema 不再保留旧库存列/表/RPC，库存改为汇总 sku_store_stock。
 * 复用约定：读取 schema 与 0081 迁移文件做静态断言，不连接数据库。
 * 关键约束：0081 重放的新函数先从库存域汇总库存并删除旧 RPC、表与列。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const DOMAIN = 'modules/mall/product/database/schema/0007_product_domain.sql'
const RPC = 'modules/mall/product/database/schema/0008_product_rpc.sql'
const PUBLIC_RPC = 'modules/mall/product/database/schema/0011_product_public_rpc.sql'
const MIGRATION = 'modules/mall/product/database/migrations/0081_retire_legacy_product_stock.sql'

describe('旧商品库存下线', () => {
    it('商品域 schema 不再包含 stock 列、旧日志表与旧库存 RPC', () => {
        const domain = read(DOMAIN)
        expect(domain).not.toContain('ck_product_skus_stock')
        expect(domain).not.toContain('CREATE TABLE IF NOT EXISTS cbos.product_stock_logs')
        expect(domain).not.toContain("'product_stock_logs'")
        const rpc = read(RPC)
        expect(rpc).not.toContain('SUM(s.stock)')
        expect(rpc).not.toContain("'stock', s.stock")
        expect(rpc).not.toContain('FUNCTION public.product_stock_')
        const pub = read(PUBLIC_RPC)
        expect(pub).not.toContain('SUM(s.stock)')
        expect(pub).not.toContain("'stock', s.stock")
    })

    it('商品与公开库存查询改为汇总库存域 sku_store_stock', () => {
        for (const file of [RPC, PUBLIC_RPC]) {
            const sql = read(file)
            expect(sql).toContain('SUM(st.stock_qty)::integer')
            expect(sql).toContain('JOIN cbos.sku_store_stock AS st ON st.tenant_id = s.tenant_id AND st.sku_id = s.id')
        }
        const rpc = read(RPC)
        expect(rpc).toContain('FROM cbos.sku_store_stock AS st')
        expect(rpc).toContain('WHERE st.tenant_id = s.tenant_id AND st.sku_id = s.id')
    })

    it('0081 迁移重放新函数并幂等删除旧 RPC、表与列', () => {
        const sql = read(MIGRATION)
        for (const fn of [
            'product_list(',
            'product_get(',
            'product_sku_batch_replace(',
            'product_public_products_list(',
            'product_public_product_get(',
        ]) {
            expect(sql).toContain(`CREATE OR REPLACE FUNCTION public.${fn}`)
        }
        for (const sig of [
            'product_stock_lookup(bigint, bigint, text)',
            'product_stock_logs(bigint, bigint, integer, integer)',
            'product_stock_in(bigint, bigint, integer, text, text)',
            'product_stock_adjust(bigint, bigint, integer, text, text)',
            'product_stock_deduct(bigint, bigint, integer, text, text)',
            'product_stock_rollback(bigint, text)',
        ]) {
            expect(sql).toContain(`DROP FUNCTION IF EXISTS public.${sig}`)
        }
        expect(sql).toContain('DROP TABLE IF EXISTS cbos.product_stock_logs;')
        expect(sql).toContain('DROP COLUMN IF EXISTS stock;')
        expect(sql.indexOf('CREATE OR REPLACE FUNCTION public.product_sku_batch_replace(')).toBeLessThan(
            sql.indexOf('DROP TABLE IF EXISTS cbos.product_stock_logs;'),
        )
    })
})
