/**
 * 运维域底座测试：校验 0030/0031 schema 的表结构、三表 RLS 与索引、RPC 脱敏与授权。
 * 复用约定：读取 schema 文件做静态断言，不连接数据库。
 * 关键约束：操作日志写入前掩码敏感字段；查询窗口最长 90 天；快照同状态幂等且仅 CREATING 可迁移。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (relativePath: string): string => readFileSync(resolve(process.cwd(), relativePath), 'utf8')
const DOMAIN_SCHEMA = 'packages/database/schema/0009_ops_core.sql'
const RPC_SCHEMA = 'packages/database/schema/0009_ops_core.sql'

const RPC_SIGNATURES = [
    '_ops_mask_jsonb(jsonb)',
    '_ops_iso_ts(timestamptz)',
    '_ops_snapshot_json(cbos.data_snapshot)',
    'operation_log_insert(bigint, jsonb)',
    'operation_log_list(bigint, jsonb)',
    'operation_log_get(bigint, bigint)',
    'log_export_audit_create(bigint, text, jsonb, integer)',
    'data_snapshot_create(bigint, jsonb)',
    'data_snapshot_mark(bigint, bigint, text, text, bigint)',
    'data_snapshot_list(bigint, jsonb)',
    'data_snapshot_get(bigint, bigint)',
    'data_snapshot_delete(bigint, bigint)',
]

describe('运维域 SQL', () => {
    it('schema 定义运维域表与 RPC 清单', () => {
        const domain = read(DOMAIN_SCHEMA)
        const rpc = read(RPC_SCHEMA)
        expect(domain).toContain('CREATE TABLE IF NOT EXISTS cbos.data_snapshot')
        expect(rpc).toContain('CREATE OR REPLACE FUNCTION public.operation_log_insert(')
        expect(rpc).toContain('CREATE OR REPLACE FUNCTION public.data_snapshot_create(')
    })

    it('三表启用 FORCE RLS 且具备状态/类型约束与查询索引', () => {
        const domain = read(DOMAIN_SCHEMA)
        for (const table of ['data_snapshot', 'operation_log', 'log_export_audit']) {
            expect(domain).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table} (`)
            expect(domain).toContain(`'${table}'`)
        }
        expect(domain).toContain("CHECK (type IN ('MANUAL', 'DAILY'))")
        expect(domain).toContain("CHECK (status IN ('CREATING', 'READY', 'FAILED', 'DELETED'))")
        expect(domain).toContain("CHECK (type IN ('operation', 'error', 'security'))")
        expect(domain).toContain('CHECK (row_count >= 0 AND row_count <= 10000)')
        expect(domain).toContain('FORCE ROW LEVEL SECURITY')
        expect(domain).toContain('idx_operation_log_type')
        expect(domain).toContain('idx_operation_log_user')
        expect(domain).toContain('idx_operation_log_ip')
        expect(domain).toContain('idx_data_snapshot_status')
    })

    it('RPC 撤销 PUBLIC 仅授 service_role，Diff 写入与读取均掩码敏感字段', () => {
        const rpc = read(RPC_SCHEMA)
        for (const signature of RPC_SIGNATURES) {
            expect(rpc).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(rpc).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
        expect(rpc).toContain('(password|passwd|pwd|token|secret|api_?key|authorization|credential|id_?card|phone|mobile|openid|unionid)')
        expect(rpc).toContain('v_before := public._ops_mask_jsonb')
        expect(rpc).toContain('public._ops_mask_jsonb(l.before_json)')
        expect(rpc).toContain('public._ops_mask_jsonb(l.after_json)')
    })

    it('日志查询限制 90 天跨度，快照仅 CREATING 可迁移且同状态幂等', () => {
        const rpc = read(RPC_SCHEMA)
        expect(rpc).toContain("INTERVAL '90 days'")
        expect(rpc).toContain('日志查询时间跨度不能超过 90 天')
        expect(rpc).toContain('READY 状态必须提供快照对象键')
        expect(rpc).toContain('IF v_row.status = v_status')
        expect(rpc).toContain("IF v_row.status <> 'CREATING' THEN")
        expect(rpc).toContain('当前快照状态不可迁移')
    })
})
