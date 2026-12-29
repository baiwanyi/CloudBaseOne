/**
 * 文件域底座测试：校验 schema、历史迁移与增量迁移一致性、三表 RLS/唯一键、RPC 授权与模块目录保护。
 * 复用约定：直接读取 schema 与 migration 文件做静态断言，不连接数据库。
 * 关键约束：删除前检查 file_relation 与模块引用，有引用拒绝；模块归属由 file_module 启用目录强校验。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const DOMAIN_SCHEMA = 'packages/database/schema/0024_files_domain.sql'
const RPC_SCHEMA = 'packages/database/schema/0025_files_rpc.sql'
const MODULE_MIGRATION = 'packages/database/migrations/0136_file_module_settings.sql'

const RPC_SIGNATURES = [
    'file_record (bigint, jsonb)',
    'file_list (bigint, jsonb)',
    'file_get (bigint, bigint)',
    'file_delete (bigint, bigint)',
    'file_usage (bigint)',
    'file_module_list (bigint)',
    'file_relation_sync (bigint, text, bigint, text, text[])',
]

describe('文件域 SQL', () => {
    it('schema 与 0136 增量迁移同步模块目录与格式约束，0154 移除 doc 并入附件', () => {
        const domain = read(DOMAIN_SCHEMA)
        const moduleMigration = read(MODULE_MIGRATION)
        const cleanupMigration = read('packages/database/migrations/0154_remove_doc_file_module.sql')
        expect(domain).toContain("ck_file_module CHECK (module ~ '^[a-z][a-z0-9_]{0,31}$')")
        expect(domain).toContain('CREATE TABLE IF NOT EXISTS cbos.file_module (')
        expect(moduleMigration).toContain('ALTER TABLE cbos.file DROP CONSTRAINT IF EXISTS ck_file_module')
        expect(moduleMigration).toContain("ck_file_module CHECK (module ~ '^[a-z][a-z0-9_]{0,31}$')")
        expect(moduleMigration).toContain('CREATE TABLE IF NOT EXISTS cbos.file_module (')
        expect(moduleMigration).toContain("(1, 'attachment', '附件', 4, 1)")
        expect(moduleMigration).not.toContain("'avatar'")
        expect(moduleMigration).not.toContain("'product'")
        expect(cleanupMigration).toContain("SET module = 'attachment'")
        expect(cleanupMigration).toContain("WHERE module_key = 'doc'")
        expect(cleanupMigration).toContain("'attachment', '附件', 4, 1")
    })

    it('文件、引用与模块三表启用 FORCE RLS 且具备唯一与索引', () => {
        const domain = read(DOMAIN_SCHEMA)
        for (const table of ['file', 'file_relation', 'file_module']) {
            expect(domain).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table} (`)
            expect(domain).toContain(`'${table}'`)
        }
        expect(domain).toContain('FORCE ROW LEVEL SECURITY')
        expect(domain).toContain('uq_file_storage_path UNIQUE (tenant_id, storage_path)')
        expect(domain).toContain('uq_file_relation UNIQUE (tenant_id, file_id, ref_type, ref_id, ref_field)')
        expect(domain).toContain('uq_file_module_key UNIQUE (tenant_id, module_key)')
        expect(domain).toContain('idx_file_relation_ref')
    })

    it('RPC 撤销 PUBLIC 仅授 service_role，校验模块启用目录并拦截被引用删除', () => {
        const rpc = read(RPC_SCHEMA)
        for (const signature of RPC_SIGNATURES) {
            expect(rpc).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(rpc).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
        expect(rpc).toContain("'INVALID_MIME'")
        expect(rpc).toContain("'INVALID_SIZE'")
        expect(rpc).toContain("'INVALID_URL'")
        expect(rpc).toContain("'INVALID_PATH'")
        expect(rpc).toContain("'INVALID_MODULE'")
        expect(rpc).toContain("'FILE_REFERENCED'")
        expect(rpc).toContain('FROM cbos.file_module AS m')
        expect(rpc).toContain('ON CONFLICT (tenant_id, storage_path) DO UPDATE SET')
        expect(rpc).toContain('COALESCE(array_length(p_file_urls, 1), 0) > 200')
        expect(rpc).toContain('FROM (SELECT DISTINCT unnest(p_file_urls) AS url) AS u')
        expect(rpc).toContain('v_modules text[]')
        expect(rpc).toContain('cardinality(v_modules) = 0 OR f.module = ANY(v_modules)')
        const listStart = rpc.indexOf('CREATE OR REPLACE FUNCTION public.file_list')
        const listEnd = rpc.indexOf('CREATE OR REPLACE FUNCTION public.file_get', listStart)
        expect(listStart).toBeGreaterThan(0)
        expect(listEnd).toBeGreaterThan(listStart)
        const listMigration = read('packages/database/migrations/0156_file_list_modules_filter.sql')
        expect(listMigration).toContain(rpc.slice(listStart, listEnd).trimEnd())
        for (const name of ['file_module_admin_list', 'file_module_upsert', 'file_module_delete', 'file_module_sync']) {
            expect(rpc).not.toContain(`FUNCTION public.${name}`)
        }
        const dropMigration = read('packages/database/migrations/0155_drop_file_module_admin_rpc.sql')
        for (const signature of [
            'file_module_admin_list(bigint)',
            'file_module_upsert(bigint, jsonb)',
            'file_module_delete(bigint, text)',
            'file_module_sync(bigint, jsonb)',
        ]) {
            expect(dropMigration).toContain(`DROP FUNCTION IF EXISTS public.${signature};`)
        }
    })
})
