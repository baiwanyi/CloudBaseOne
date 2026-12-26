/**
 * 文件孤儿检查与旧媒体退役测试：校验 0028/0076 逐字同步、RPC 授权与审计清理切到新文件表。
 * 复用约定：读取 schema、migration 与 auditor 源码做静态断言，不连接数据库与云存储。
 * 关键约束：仅返回传入路径中已登记记录；旧媒体表、RPC 与触发器不再出现在最终态 schema。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('文件孤儿检查与旧媒体退役', () => {
    it('file_orphan_check 的 schema 与 migration 逐字同步', () => {
        expect(read('packages/database/schema/0028_file_orphan_check.sql')).toBe(
            read('packages/database/migrations/0076_file_orphan_check.sql'),
        )
    })

    it('file_orphan_check 仅返回传入路径中已登记文件并仅授 service_role', () => {
        const sql = read('packages/database/schema/0028_file_orphan_check.sql')
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.file_orphan_check(p_tenant_id bigint, p_paths text[])')
        expect(sql).toContain('RETURNS jsonb')
        expect(sql).toContain('f.storage_path = ANY(COALESCE(p_paths, ARRAY[]::text[]))')
        expect(sql).toContain("COALESCE(jsonb_agg(DISTINCT f.storage_path), '[]'::jsonb)")
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.file_orphan_check(bigint, text[]) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.file_orphan_check(bigint, text[]) TO service_role;')
    })

    it('auditor 孤儿清理使用新文件表 RPC 与 uploads 前缀', () => {
        const cleaner = read('cloudfunctions/auditor/lib/media-cleaner.ts')
        expect(cleaner).toContain("'file_orphan_check'")
        expect(cleaner).toContain('uploads/${DEFAULT_TENANT_ID}')
        expect(cleaner).not.toContain('content_media_orphan_check')
        expect(cleaner).not.toContain('p_file_keys')
    })

    it('旧媒体迁移文件已移除且退役迁移先删触发器与函数再删表', () => {
        for (const legacy of [
            '0007_media_rpc.sql',
            '0012_upload_relation.sql',
            '0013_media_rpc.sql',
            '0059_upload_relations_rls.sql',
        ]) {
            expect(() => read(`packages/database/migrations/${legacy}`)).toThrow()
        }
        const retire = read('packages/database/migrations/0075_retire_legacy_media.sql')
        expect(retire).toContain('DROP TRIGGER IF EXISTS trg_post_upload_relations ON cbos.posts;')
        expect(retire.indexOf('DROP TRIGGER IF EXISTS trg_post_upload_relations')).toBeLessThan(
            retire.indexOf('DROP TABLE IF EXISTS cbos.uploads;'),
        )
    })
})
