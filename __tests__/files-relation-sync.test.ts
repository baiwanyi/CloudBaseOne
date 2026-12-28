/**
 * 文件引用同步测试：校验 0026/0073 基座仅保留通用 URL 提取、0027/0074 内容触发器、业务触发器清理迁移。
 * 复用约定：直接读取 schema 与 migration 文件做静态断言，不连接数据库。
 * 关键约束：基座不得包含商品等业务表名；内容正文触发器按 ref_type/ref_field 同步引用并在删除时清空。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const SCHEMA = 'packages/database/schema/0026_file_relation_entity_sync.sql'
const MIGRATION = 'packages/database/migrations/0073_file_relation_entity_sync.sql'
const POST_SCHEMA = 'packages/database/schema/0027_post_file_relation_sync.sql'
const POST_MIGRATION = 'packages/database/migrations/0074_post_file_relation_sync.sql'
const DROP_PRODUCT = 'packages/database/migrations/0149_drop_product_file_relation_sync.sql'

describe('文件引用同步 SQL 归属', () => {
    it('0026 与 0073 逐字同步且仅保留通用文本 URL 提取', () => {
        const sql = read(SCHEMA)
        expect(sql).toBe(read(MIGRATION))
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

    it('清理迁移按表存在性删除商品触发器与函数', () => {
        const sql = read(DROP_PRODUCT)
        expect(sql).toContain("to_regclass('cbos.products') IS NOT NULL")
        expect(sql).toContain('DROP TRIGGER IF EXISTS trg_product_file_relations ON cbos.products;')
        expect(sql).toContain('DROP FUNCTION IF EXISTS public.sync_product_file_relations();')
        expect(sql).toContain('DROP FUNCTION IF EXISTS public._file_urls_from_images(jsonb);')
    })

    it('内容正文触发器按 URL 同步 post/content 引用并在删除或清空时移除', () => {
        expect(read(POST_SCHEMA)).toBe(read(POST_MIGRATION))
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
