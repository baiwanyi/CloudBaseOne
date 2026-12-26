/**
 * 文件域底座测试：校验 0024/0025 与迁移逐字同步、文件与引用表 RLS/唯一键、RPC 授权与删除引用保护。
 * 复用约定：直接读取 schema 与 migration 文件做静态断言，不连接数据库。
 * 关键约束：删除前检查 file_relation，有引用拒绝；URL/路径/大小/模块白名单校验；引用同步先删后插。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const DOMAIN_SCHEMA = 'packages/database/schema/0024_files_domain.sql'
const DOMAIN_MIGRATION = 'packages/database/migrations/0071_files_domain.sql'
const RPC_SCHEMA = 'packages/database/schema/0025_files_rpc.sql'
const RPC_MIGRATION = 'packages/database/migrations/0072_files_rpc.sql'

const RPC_SIGNATURES = [
    'file_record (bigint, jsonb)',
    'file_list (bigint, jsonb)',
    'file_get (bigint, bigint)',
    'file_delete (bigint, bigint)',
    'file_usage (bigint)',
    'file_relation_sync (bigint, text, bigint, text, text[])',
]

describe('文件域 SQL', () => {
    it('schema 与 migration 两套文件逐字同步', () => {
        expect(read(DOMAIN_SCHEMA)).toBe(read(DOMAIN_MIGRATION))
        expect(read(RPC_SCHEMA)).toBe(read(RPC_MIGRATION))
    })

    it('文件与引用表启用 FORCE RLS 且具备唯一与引用索引', () => {
        const domain = read(DOMAIN_SCHEMA)
        for (const table of ['file', 'file_relation']) {
            expect(domain).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table} (`)
            expect(domain).toContain(`'${table}'`)
        }
        expect(domain).toContain('FORCE ROW LEVEL SECURITY')
        expect(domain).toContain('uq_file_storage_path UNIQUE (tenant_id, storage_path)')
        expect(domain).toContain('uq_file_relation UNIQUE (tenant_id, file_id, ref_type, ref_id, ref_field)')
        expect(domain).toContain("ck_file_module CHECK (module IN ('avatar', 'product', 'doc', 'attachment'))")
        expect(domain).toContain('idx_file_relation_ref')
    })

    it('RPC 撤销 PUBLIC 仅授 service_role，校验白名单并拦截被引用文件删除', () => {
        const rpc = read(RPC_SCHEMA)
        for (const signature of RPC_SIGNATURES) {
            expect(rpc).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(rpc).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
        expect(rpc).toContain("'INVALID_MIME'")
        expect(rpc).toContain("'INVALID_SIZE'")
        expect(rpc).toContain("'INVALID_URL'")
        expect(rpc).toContain("'INVALID_PATH'")
        expect(rpc).toContain("'FILE_REFERENCED'")
        expect(rpc).toContain('ON CONFLICT (tenant_id, storage_path) DO UPDATE SET')
        expect(rpc).toContain("COALESCE(array_length(p_file_urls, 1), 0) > 200")
        expect(rpc).toContain('FROM (SELECT DISTINCT unnest(p_file_urls) AS url) AS u')
    })
})
