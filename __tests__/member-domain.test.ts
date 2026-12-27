/**
 * 会员域底座测试：校验 member 域 schema 与迁移逐字同步、RLS 策略与账本 RPC 授权清单。
 * 复用约定：直接读取 packages/database 下的 SQL 文件做静态一致性断言，不连接数据库。
 * 关键约束：三条账本分表且各自具备 order_id 幂等唯一索引；写入 RPC 撤销 PUBLIC 并仅授 service_role。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const DOMAIN_SCHEMA = 'modules/mall/member/database/schema/0014_member_domain.sql'
const DOMAIN_MIGRATION = 'modules/mall/member/database/migrations/0056_member_domain.sql'
const RPC_SCHEMA = 'modules/mall/member/database/schema/0015_member_rpc.sql'
const RPC_MIGRATION = 'modules/mall/member/database/migrations/0057_member_rpc.sql'

const RPC_SIGNATURES = [
    'member_customer_resolve(bigint, text)',
    'member_customer_upsert(bigint, text, jsonb)',
    'member_customer_list(bigint, text, integer, integer)',
    'member_wallet_get(bigint, bigint)',
    'member_growth_apply(bigint, bigint, bigint, text, bigint, text, text)',
    'member_point_apply(bigint, bigint, bigint, text, bigint, timestamptz, text, text)',
    'member_wallet_apply(bigint, bigint, bigint, text, bigint, bigint, text, text)',
    'member_ledger_list(bigint, bigint, text, integer, integer)',
]

describe('会员域 SQL', () => {
    it('schema 与 migration 两套文件逐字同步', () => {
        expect(read(DOMAIN_SCHEMA)).toBe(read(DOMAIN_MIGRATION))
        expect(read(RPC_SCHEMA)).toBe(read(RPC_MIGRATION))
    })

    it('七张表启用 FORCE RLS，三条账本分表且具备订单幂等唯一索引', () => {
        const domain = read(DOMAIN_SCHEMA)
        for (const table of [
            'customer',
            'member_level',
            'member_growth_log',
            'member_point_log',
            'member_wallet',
            'member_wallet_ledger',
            'member_consent',
        ]) {
            expect(domain).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table} (`)
            expect(domain).toContain(`'${table}'`)
        }
        expect(domain).toContain('FORCE ROW LEVEL SECURITY')
        expect(domain).toContain("current_setting(''app.current_tenant'', true)::bigint")
        expect(domain).toContain('uq_customer_openid UNIQUE (tenant_id, openid)')
        expect(domain).toContain('uq_member_growth_order')
        expect(domain).toContain('uq_member_point_order')
        expect(domain).toContain('uq_member_wallet_ledger_order')
        expect(domain).toContain('balance_cents >= 0')
        expect(domain).toContain('bonus_balance_cents >= 0')
        expect(domain).toContain('version >= 1')
    })

    it('账本 RPC 撤销 PUBLIC 仅授 service_role，具备幂等与余额保护分支', () => {
        const rpc = read(RPC_SCHEMA)
        for (const signature of RPC_SIGNATURES) {
            expect(rpc).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(rpc).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
        expect(rpc).toContain("'idempotent'")
        expect(rpc).toContain("'INSUFFICIENT_BALANCE'")
        expect(rpc).toContain("'INSUFFICIENT'")
        expect(rpc).toContain("'CUSTOMER_NOT_FOUND'")
        expect(rpc).toContain('FOR UPDATE')
        expect(rpc).toContain('version = w.version + 1')
    })
})
