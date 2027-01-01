/**
 * 文件引用同步测试：校验 0026 基座仅保留通用 URL 提取、0027 内容触发器与业务残留清理。
 * 复用约定：直接读取 schema 文件做静态断言，不连接数据库。
 * 关键约束：基座不得包含商品等业务表名；内容正文触发器按 ref_type/ref_field 同步引用并在删除时清空。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const SCHEMA = 'packages/database/schema/0008_file_relations.sql'
const POST_SCHEMA = 'packages/database/schema/0008_file_relations.sql'

describe('文件引用同步 SQL 归属', () => {
    it('0026 基座仅保留通用文本 URL 提取', () => {
        const sql = read(SCHEMA)
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public._file_urls_from_text(p_text text)')
        expect(sql).toContain('LIMIT 200')
        expect(sql).toContain('length(matched.url) <= 1024')
        expect(sql).toContain('REVOKE ALL ON FUNCTION public._file_urls_from_text(text) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public._file_urls_from_text(text) TO service_role;')
    })

    it('基座不再引用商品业务表与触发器', () => {
        const sql = read(SCHEMA)
        for (const forbidden of [
            'cbos.products',
            'product_categories',
            'product_brands',
            'product_skus',
            '_file_urls_from_images',
            'sync_product_file_relations',
        ]) {
            expect(sql).not.toContain(forbidden)
        }
    })

    it('最终态基座 schema 不含商品触发器与图集提取函数', () => {
        const sql = read(SCHEMA) + read(POST_SCHEMA)
        for (const forbidden of [
            "to_regclass('cbos.products')",
            'trg_product_file_relations',
            'DROP FUNCTION IF EXISTS public.sync_product_file_relations();',
            'DROP FUNCTION IF EXISTS public._file_urls_from_images(jsonb);',
        ]) {
            expect(sql).not.toContain(forbidden)
        }
    })

    it('内容正文触发器按 URL 同步 post/content 引用并在删除或清空时移除', () => {
        expect(read(POST_SCHEMA)).toContain('CREATE TRIGGER trg_post_file_relations')
        const sql = read(POST_SCHEMA)
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.sync_post_file_relations()')
        expect(sql).toContain('AFTER INSERT OR UPDATE OF content OR DELETE ON cbos.posts')
        expect(sql).toContain(
            "PERFORM public.file_relation_sync(NEW.tenant_id, 'post', NEW.id, 'content', public._file_urls_from_text(NEW.content));",
        )
        expect(sql).toContain("IF TG_OP = 'DELETE' THEN")
        expect(sql).toContain("public.file_relation_sync(OLD.tenant_id, 'post', OLD.id, 'content', ARRAY[]::text[])")
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.sync_post_file_relations() FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.sync_post_file_relations() TO service_role;')
    })
})
