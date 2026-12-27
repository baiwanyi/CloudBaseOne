/**
 * 物流域底座测试：校验 0022/0023 与迁移逐字同步、账号/运单/打印表 RLS 与唯一索引、RPC 授权与状态机。
 * 复用约定：直接读取 schema 与 migration 文件做静态断言，不连接数据库。
 * 关键约束：账号凭证不回显；运单号/配送单号租户内部分唯一；运单状态仅允许白名单迁移且同状态幂等。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const DOMAIN_SCHEMA = 'modules/mall/logistics/database/schema/0022_logistics_domain.sql'
const DOMAIN_MIGRATION = 'modules/mall/logistics/database/migrations/0069_logistics_domain.sql'
const RPC_SCHEMA = 'modules/mall/logistics/database/schema/0023_logistics_rpc.sql'
const RPC_MIGRATION = 'modules/mall/logistics/database/migrations/0070_logistics_rpc.sql'

const RPC_SIGNATURES = [
    'logistics_account_upsert (bigint, jsonb)',
    'logistics_account_list (bigint, text)',
    'logistics_account_unbind (bigint, bigint)',
    'logistics_delivery_create (bigint, jsonb)',
    'logistics_delivery_get (bigint, bigint)',
    'logistics_delivery_resolve (text, text)',
    'logistics_delivery_list (bigint, jsonb)',
    'logistics_delivery_transition (bigint, bigint, text, jsonb)',
    'logistics_print_record_create (bigint, jsonb)',
    'logistics_print_records (bigint, jsonb)',
]

describe('物流域 SQL', () => {
    it('schema 与 migration 两套文件逐字同步', () => {
        expect(read(DOMAIN_SCHEMA)).toBe(read(DOMAIN_MIGRATION))
        expect(read(RPC_SCHEMA)).toBe(read(RPC_MIGRATION))
    })

    it('三张物流表启用 FORCE RLS 且运单与打印具备约束', () => {
        const domain = read(DOMAIN_SCHEMA)
        for (const table of ['logistics_account', 'delivery', 'print_record']) {
            expect(domain).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table} (`)
            expect(domain).toContain(`'${table}'`)
        }
        expect(domain).toContain('FORCE ROW LEVEL SECURITY')
        expect(domain).toContain('uq_delivery_waybill')
        expect(domain).toContain('uq_delivery_flash')
        expect(domain).toContain('encrypted_credential')
        expect(domain).toContain("ck_print_record_size CHECK (print_size IN ('76x130', '100x150', 'A4'))")
        expect(domain).toContain("ck_delivery_status CHECK (status IN (")
    })

    it('RPC 撤销 PUBLIC 仅授 service_role，凭证不回显且状态机校验完整', () => {
        const rpc = read(RPC_SCHEMA)
        for (const signature of RPC_SIGNATURES) {
            expect(rpc).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(rpc).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
        expect(rpc).toContain("'****' || right(a.account_no, 4)")
        expect(rpc).toContain("'accountNoMasked'")
        expect(rpc).toContain("'DUPLICATE_WAYBILL'")
        expect(rpc).toContain("'DUPLICATE_FLASH_ORDER'")
        expect(rpc).toContain('FOR UPDATE')
        expect(rpc).toContain("IF v_row.status = v_status THEN")
        expect(rpc).toContain("'不允许的运单状态流转'")
        expect(rpc).toContain("'INVALID_PRINT_SIZE'")
        expect(rpc).toContain("'tenantId', d.tenant_id")
    })
})
