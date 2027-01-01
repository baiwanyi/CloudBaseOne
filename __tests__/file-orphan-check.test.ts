/**
 * 文件孤儿检查与旧媒体退役测试：校验 0028 schema 的函数与授权、审计清理切到新文件表。
 * 复用约定：读取 schema 与 auditor 源码做静态断言，不连接数据库与云存储。
 * 关键约束：仅返回传入路径中已登记记录且跨租户全局反查；旧媒体表、RPC 与触发器不再出现在最终态 schema。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('文件孤儿检查与旧媒体退役', () => {
    it('0028 schema 定义 file_orphan_check 函数与 service_role 授权', () => {
        const sql = read('packages/database/schema/0008_file_relations.sql')
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.file_orphan_check(p_paths text[])')
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.file_orphan_check(text[]) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.file_orphan_check(text[]) TO service_role;')
    })

    it('file_orphan_check 跨租户返回传入路径中已登记文件并仅授 service_role', () => {
        const sql = read('packages/database/schema/0008_file_relations.sql')
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.file_orphan_check(p_paths text[])')
        expect(sql).toContain('RETURNS jsonb')
        expect(sql).toContain('f.storage_path = ANY(COALESCE(p_paths, ARRAY[]::text[]))')
        expect(sql).toContain("COALESCE(jsonb_agg(DISTINCT f.storage_path), '[]'::jsonb)")
        expect(sql).not.toContain('p_tenant_id')
        expect(sql).toContain('DROP FUNCTION IF EXISTS public.file_orphan_check(bigint, text[]);')
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.file_orphan_check(text[]) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.file_orphan_check(text[]) TO service_role;')
    })

    it('auditor 孤儿清理使用新文件表 RPC 与 uploads 前缀', () => {
        const cleaner = read('cloudfunctions/auditor/lib/media-cleaner.ts')
        expect(cleaner).toContain("'file_orphan_check'")
        expect(cleaner).toContain("const UPLOAD_PREFIX = 'uploads'")
        expect(cleaner).toContain('p_paths: chunk')
        expect(cleaner).not.toContain('p_tenant_id')
        expect(cleaner).not.toContain('content_media_orphan_check')
        expect(cleaner).not.toContain('p_file_keys')
    })

    it('最终态 schema 不含旧媒体表、RPC 与触发器', () => {
        const finalState = [
            read('packages/database/schema/0007_files.sql'),
            read('packages/database/schema/0007_files.sql'),
            read('packages/database/schema/0008_file_relations.sql'),
        ].join('\n')
        for (const legacy of [
            'cbos.uploads',
            'cbos.uploadmeta',
            'cbos.upload_relations',
            'trg_post_upload_relations',
            'content_media_orphan_check',
            'content_upload_relation_sync',
        ]) {
            expect(finalState).not.toContain(legacy)
        }
    })
})
