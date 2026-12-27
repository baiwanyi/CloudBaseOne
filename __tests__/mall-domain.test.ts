/**
 * 商城 6.1 域测试：校验 0039/0089 与 0040/0090 逐字同步、表 RLS 与约束、公开接口白名单/空态与回调安全规则。
 * 复用约定：读取 schema 与 migration 源码做静态断言，不连接数据库；真实行为由线上 SQL 冒烟验证。
 * 关键约束：商城表全部启用 FORCE RLS；公开接口只展示上架且商城可见商品且不返回编码；地址地址归属顾客本人。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const DOMAIN = 'modules/mall/mall/database/schema/0039_mall_domain.sql'
const RPC = 'modules/mall/mall/database/schema/0040_mall_rpc.sql'

const MALL_FUNCTIONS = [
    'scene_code_resolve(text)',
    'mall_home(bigint, jsonb)',
    'mall_category(bigint, jsonb)',
    'mall_detail(bigint, bigint)',
    'mall_freight_template_list(bigint)',
    'mall_freight_template_upsert(bigint, jsonb)',
    'customer_address_list(bigint, bigint)',
    'customer_address_upsert(bigint, jsonb)',
    'customer_address_delete(bigint, jsonb)',
    'quota_counter_get(bigint, jsonb)',
    'quota_counter_increment(bigint, jsonb)',
]

describe('商城 6.1 数据模型', () => {
    it('0039 与 0089 逐字同步，四张租户表启用 FORCE RLS 与默认唯一约束', () => {
        const sql = read(DOMAIN)
        expect(sql).toBe(read('modules/mall/mall/database/migrations/0089_mall_domain.sql'))
        for (const table of ['scene_code', 'quota_counter', 'customer_address', 'mall_freight_template']) {
            expect(sql).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table}`)
        }
        const arrayMatch = /FOREACH tbl IN ARRAY ARRAY\[([\s\S]*?)\] LOOP/u.exec(sql)
        expect(arrayMatch).not.toBeNull()
        const list = arrayMatch?.[1] ?? ''
        for (const table of ['scene_code', 'quota_counter', 'customer_address', 'mall_freight_template']) {
            expect(list).toContain(`'${table}'`)
        }
        expect(sql).toContain('ENABLE ROW LEVEL SECURITY')
        expect(sql).toContain('FORCE ROW LEVEL SECURITY')
        expect(sql).toContain('CREATE POLICY tenant_isolation ON cbos.%I')
        expect(sql).toContain('CONSTRAINT uq_scene_code UNIQUE (code)')
        expect(sql).toContain("CONSTRAINT ck_scene_code_type CHECK (code_type IN ('MERCHANT_HOME', 'CUSTOMER_QUOTE', 'AGENT_SCENE', 'COLLECTION', 'MALL'))")
        expect(sql).toContain('CONSTRAINT uq_quota_counter UNIQUE (tenant_id, quota_key, period)')
        expect(sql).toContain("CONSTRAINT ck_quota_counter_key CHECK (quota_key IN ('mall_sku', 'mall_order_monthly'))")
        expect(sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_address_default ON cbos.customer_address (tenant_id, customer_id) WHERE is_default')
        expect(sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS uq_mall_freight_default ON cbos.mall_freight_template (tenant_id) WHERE is_default')
        expect(sql).toContain("CONSTRAINT ck_customer_address_phone CHECK (phone ~ '^[0-9+\\- ]{5,32}$')")
    })
})

describe('商城 6.1 RPC', () => {
    it('0040 与 0090 逐字同步，11 个函数仅授 service_role', () => {
        const sql = read(RPC)
        expect(sql).toBe(read('modules/mall/mall/database/migrations/0090_mall_rpc.sql'))
        for (const signature of MALL_FUNCTIONS) {
            expect(sql).toContain(`CREATE OR REPLACE FUNCTION public.${signature.split('(')[0]}(`)
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
    })

    it('公开商城接口按上架与商城可见过滤，返回统一空态且不暴露编码与成本', () => {
        const sql = read(RPC)
        expect(sql).toContain('p.status = 1 AND p.mall_visible')
        expect(sql).toContain('p.mall_channel = v_channel')
        expect(sql).toContain("'NO_MALL_PRODUCTS'")
        expect(sql).toContain("'NO_MATCHED_PRODUCTS'")
        expect(sql).toContain("'PRODUCT_NOT_AVAILABLE'")
        expect(sql).toContain("'emptyReason'")
        expect(sql).toContain("'mallChannel'")
        expect(sql).not.toContain('cost')
        const detailStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.mall_detail')
        const detailEnd = sql.indexOf('CREATE OR REPLACE FUNCTION public.mall_freight_template_list')
        expect(detailStart).toBeGreaterThan(-1)
        expect(detailEnd).toBeGreaterThan(detailStart)
        const detailSql = sql.slice(detailStart, detailEnd)
        expect(detailSql).not.toContain('p.code')
        expect(detailSql).not.toContain('s.code')
        expect(detailSql).not.toContain("'cost")
    })

    it('场景码解析过滤停用与过期，运费模板与顾客地址接口执行白名单与归属校验', () => {
        const sql = read(RPC)
        expect(sql).toContain('AND c.status = 1')
        expect(sql).toContain('AND (c.expires_at IS NULL OR c.expires_at > NOW())')
        expect(sql).toContain("WHERE k NOT IN ('kind', 'baseFeeCents', 'extraFeeCents', 'freeThresholdCents', 'regions')")
        expect(sql).toContain("v_rule ? 'regions'")
        expect(sql).toContain('jsonb_array_length(v_rule->\'regions\') > 100')
        expect(sql).toContain('FROM cbos.customer_address AS a')
        expect(sql).toContain('WHERE a.tenant_id = p_tenant_id AND a.customer_id = v_customer AND a.id = v_id')
        expect(sql).toContain("SET is_default = TRUE, updated_at = NOW()")
        const upsertStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.customer_address_upsert')
        const upsertEnd = sql.indexOf('CREATE OR REPLACE FUNCTION public.customer_address_delete')
        const upsertSql = sql.slice(upsertStart, upsertEnd)
        expect(upsertSql).toContain('v_phone !~ \'^[0-9+\\- ]{5,32}$\'')
        expect(upsertSql).toContain('a.customer_id = v_customer')
        expect(upsertSql).toContain('SET is_default = FALSE, updated_at = NOW()')
    })

    it('配额计数仅接受白名单键、支持上限拒绝与月度周期', () => {
        const sql = read(RPC)
        expect(sql).toContain("IF v_key NOT IN ('mall_sku', 'mall_order_monthly') THEN")
        expect(sql).toContain("'QUOTA_EXCEEDED'")
        expect(sql).toContain("WHEN v_key = 'mall_order_monthly' THEN to_char(NOW(), 'YYYY-MM') ELSE '' END")
        expect(sql).toContain('v_limit IS NOT NULL AND v_used + v_delta > v_limit')
    })
})
