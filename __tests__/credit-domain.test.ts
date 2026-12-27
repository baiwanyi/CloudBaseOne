/**
 * 租户积分计费测试：校验 0037/0087 与 0038/0088 逐字同步、积分域表 RLS 与字段类型、RPC 计算与幂等/授权规则。
 * 复用约定：读取 schema、migration 源码做静态断言，不连接数据库；真实行为由线上 SQL 冒烟验证。
 * 关键约束：积分表与顾客积分账本隔离；金额为整数 BIGINT、比率为 NUMERIC；发放与消费按幂等键唯一；授权仅 service_role。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const DOMAIN = 'modules/mall/credit/database/schema/0037_credit_domain.sql'
const DOMAIN_MIGRATION = 'modules/mall/credit/database/migrations/0087_credit_domain.sql'
const RPC = 'modules/mall/credit/database/schema/0038_credit_rpc.sql'
const RPC_MIGRATION = 'modules/mall/credit/database/migrations/0088_credit_rpc.sql'

const CREDIT_FUNCTIONS = [
    'credit_grant(bigint, jsonb)',
    'credit_consume_reserve(bigint, jsonb)',
    'credit_consume_commit(bigint, jsonb)',
    'credit_consume_release(bigint, jsonb)',
    'credit_balance_get(bigint)',
    'credit_policy_get(bigint)',
    'credit_policy_upsert(bigint, jsonb)',
    'credit_price_catalog_list()',
    'credit_pack_list()',
]

describe('租户积分计费数据模型', () => {
    it('0037 与 0087 逐字同步，包含 8 张表、约束与默认目录种子', () => {
        const sql = read(DOMAIN)
        expect(sql).toBe(read(DOMAIN_MIGRATION))
        for (const table of [
            'credit_account',
            'credit_grant',
            'credit_ledger',
            'credit_consumption',
            'credit_pack',
            'credit_price_catalog',
            'tenant_credit_policy',
            'credit_migration_snapshot',
        ]) {
            expect(sql).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table}`)
        }
        expect(sql).toContain('CONSTRAINT uq_credit_grant_idem UNIQUE (tenant_id, idempotency_key)')
        expect(sql).toContain('CONSTRAINT uq_credit_consumption_idem UNIQUE (tenant_id, idempotency_key)')
        expect(sql).toContain('CONSTRAINT uq_credit_ledger_idem UNIQUE (tenant_id, idempotency_key)')
        expect(sql).toContain('CONSTRAINT uq_credit_pack_code UNIQUE (code)')
        expect(sql).toContain('CONSTRAINT uq_credit_price_event UNIQUE (event_type)')
        expect(sql).toContain("CONSTRAINT ck_credit_consumption_status CHECK (status IN ('AUTH', 'COMMIT', 'ROLLBACK'))")
        expect(sql).toContain("CONSTRAINT ck_tenant_credit_policy_strategy CHECK (shortfall_strategy IN ('STRICT', 'DEGRADED', 'GRACE'))")
        expect(sql).toContain("'pack_1000', '1,000 积分加量包', 1000, 5000")
        expect(sql).toContain("('order_create', 1, 1000, 1)")
        expect(sql).toContain("('image_generate', 100, 1000, 1)")
        expect(sql).toContain('ON CONFLICT (code) DO NOTHING')
        expect(sql).toContain('ON CONFLICT (event_type) DO NOTHING')
    })

    it('租户表启用 FORCE RLS 与 tenant_isolation，金额为 BIGINT、比率为 NUMERIC，且与顾客积分隔离', () => {
        const sql = read(DOMAIN)
        expect(sql).toContain('ENABLE ROW LEVEL SECURITY')
        expect(sql).toContain('FORCE ROW LEVEL SECURITY')
        expect(sql).toContain('CREATE POLICY tenant_isolation ON cbos.%I')
        const arrayMatch = /FOREACH tbl IN ARRAY ARRAY\[([\s\S]*?)\] LOOP/u.exec(sql)
        expect(arrayMatch).not.toBeNull()
        const list = arrayMatch?.[1] ?? ''
        for (const table of [
            'credit_account',
            'credit_grant',
            'credit_ledger',
            'credit_consumption',
            'tenant_credit_policy',
            'credit_migration_snapshot',
        ]) {
            expect(list).toContain(`'${table}'`)
        }
        expect(list).not.toContain('credit_pack')
        expect(list).not.toContain('credit_price_catalog')
        expect(sql).toMatch(/available\s+BIGINT/u)
        expect(sql).toMatch(/frozen\s+BIGINT/u)
        expect(sql).toMatch(/amount\s+BIGINT NOT NULL/u)
        expect(sql).toMatch(/base_credits\s+BIGINT NOT NULL/u)
        expect(sql).toMatch(/complexity_factor_milli\s+INTEGER/u)
        expect(sql).toMatch(/unit_price_milli\s+BIGINT NOT NULL/u)
        expect(sql).not.toContain('member_point_log')
        expect(sql).not.toContain('member_wallet')
    })
})

describe('租户积分计费 RPC', () => {
    it('0038 与 0088 逐字同步，函数仅授 service_role', () => {
        const sql = read(RPC)
        expect(sql).toBe(read(RPC_MIGRATION))
        for (const signature of CREDIT_FUNCTIONS) {
            expect(sql).toContain(`CREATE OR REPLACE FUNCTION public.${signature.split('(')[0]}(`)
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
    })

    it('服务端计算单价与金额、按幂等键去重并实现三段式预留/提交/释放', () => {
        const sql = read(RPC)
        expect(sql).toContain('v_unit_milli := ROUND(v_base::numeric * v_factor_milli::numeric * v_multiplier)::bigint')
        expect(sql).toContain('v_amount := CEIL(v_unit_milli::numeric * v_units / 1000.0)::bigint')
        expect(sql).toContain('price_multipliers_json->>v_event')
        expect(sql).toContain("v_mult_text ~ '^[0-9]{1,2}(\\.[0-9]{1,4})?$'")
        expect(sql).toContain("'INSUFFICIENT_CREDIT'")
        expect(sql).toContain("'PRICE_NOT_CONFIGURED'")
        expect(sql).toContain("'SKIPPED'")
        expect(sql).toContain('ON CONFLICT (tenant_id, idempotency_key) DO NOTHING')
        expect(sql).toContain('FOR UPDATE')
        expect(sql).toContain('consumedThisMonth')
        expect(sql).toContain("'baseCredits', c.base_credits")
        expect(sql).toContain("'complexityFactorMilli', c.complexity_factor_milli")
        expect(sql).toContain(
            `to_char(a.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`,
        )
    })

    it('提交按到期与来源优先级跨批次扣减并支持不足差额记录', () => {
        const sql = read(RPC)
        expect(sql).toContain('ORDER BY g.expires_at ASC NULLS LAST')
        expect(sql).toContain("WHEN 'SUBSCRIPTION' THEN 1")
        expect(sql).toContain("WHEN 'CAMPAIGN' THEN 2")
        expect(sql).toContain("WHEN 'PACK' THEN 3")
        expect(sql).toContain("WHEN 'COMPENSATION' THEN 4")
        expect(sql).toContain("WHEN 'MIGRATION' THEN 5")
        expect(sql).toContain('v_take := LEAST(v_grant.remaining, v_left)')
        expect(sql).toContain("v_ledger_key := 'commit:' || v_row.idempotency_key || ':' || v_grant.id::text")
        expect(sql).toContain("v_ledger_key := 'commit:' || v_row.idempotency_key || ':shortfall'")
        expect(sql).toContain("'shortfall', v_left")
        expect(sql).toContain('frozen = GREATEST(a.frozen - v_row.amount, 0)')
        expect(sql).toContain('available = a.available + v_row.amount')
        expect(sql).toContain('available = a.available - v_amount')
    })
})
