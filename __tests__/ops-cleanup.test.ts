/**
 * 运维清理测试：校验 0032/0082 逐字同步、清理 RPC 约束与授权，以及 auditor 清理器接线。
 * 复用约定：读取 schema、migration 与 auditor 源码做静态断言，不连接数据库与云存储。
 * 关键约束：日志按保留期清理；快照仅清理过期或已删除记录；对象删除失败保留元数据重试。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const SCHEMA = 'packages/database/schema/0032_ops_cleanup_rpc.sql'
const MIGRATION = 'packages/database/migrations/0082_ops_cleanup_rpc.sql'

describe('运维清理 RPC 与审计任务', () => {
    it('schema 与 migration 逐字同步且函数仅授 service_role', () => {
        const sql = read(SCHEMA)
        expect(sql).toBe(read(MIGRATION))
        for (const signature of [
            'operation_log_cleanup(bigint, integer)',
            'ops_expired_snapshots(bigint, integer)',
            'ops_purge_snapshots(bigint, bigint[])',
        ]) {
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
    })

    it('日志按租户与保留期删除，快照只清理过期或已删除记录', () => {
        const sql = read(SCHEMA)
        expect(sql).toContain("p_retention_days < 1 OR p_retention_days > 3650")
        expect(sql).toContain("l.created_at < NOW() - (p_retention_days * INTERVAL '1 day')")
        expect(sql).toContain("x.status = 'DELETED'")
        expect(sql).toContain('x.expired_at <= NOW()')
        expect(sql).toContain('array_length(p_ids, 1) > 100')
        expect(sql).toContain('v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100)')
    })

    it('auditor 接入日志清理与快照对象清理，删除对象失败时保留元数据', () => {
        const cleaner = read('cloudfunctions/auditor/lib/ops-cleaner.ts')
        expect(cleaner).toContain("'operation_log_cleanup'")
        expect(cleaner).toContain("'ops_expired_snapshots'")
        expect(cleaner).toContain("'ops_purge_snapshots'")
        expect(cleaner).toContain("'ops_retention_settings'")
        expect(cleaner).toContain('logRetentionDays')
        expect(cleaner).toContain('snapshotRetentionDays')
        expect(cleaner).toContain('snapshots/${DEFAULT_TENANT_ID}')
        expect(cleaner).toContain('删除快照对象失败，保留元数据重试')
        const index = read('cloudfunctions/auditor/index.ts')
        expect(index).toContain("import { cleanupExpiredOperationData } from './lib/ops-cleaner'")
        expect(index).toContain('expiredLogs: opsCleanup.expiredLogs')
        expect(index).toContain('expiredSnapshots: opsCleanup.expiredSnapshots')
    })

    it('保留期配置 RPC 与快照默认过期读取 system_config 并在越界时回落默认值', () => {
        const retentionSchema = 'packages/database/schema/0033_ops_retention.sql'
        const retentionMigration = 'packages/database/migrations/0083_ops_retention.sql'
        const retention = read(retentionSchema)
        expect(retention).toBe(read(retentionMigration))
        expect(retention).toContain('CREATE OR REPLACE FUNCTION public.ops_retention_settings(p_tenant_id bigint)')
        expect(retention).toContain("c.config_key = 'log_retention_days'")
        expect(retention).toContain("c.config_key = 'snapshot_retention_days'")
        expect(retention).toContain('c.config_value::integer BETWEEN 1 AND 3650')
        expect(retention).toContain("), 90)")
        expect(retention).toContain("), 30)")
        expect(retention).toContain('REVOKE ALL ON FUNCTION public.ops_retention_settings(bigint) FROM PUBLIC;')
        expect(retention).toContain('GRANT EXECUTE ON FUNCTION public.ops_retention_settings(bigint) TO service_role;')
        const opsRpc = read('packages/database/schema/0031_ops_rpc.sql')
        expect(opsRpc).toContain("c.config_key = 'snapshot_retention_days'")
        expect(opsRpc).toContain("NOW() + (v_retention_days * INTERVAL '1 day')")
        expect(opsRpc).toBe(read('packages/database/migrations/0080_ops_rpc.sql'))
    })
})
