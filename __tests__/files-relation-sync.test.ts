/**
 * 文件引用同步测试：校验 0026/0073 逐字同步、商品/分类/品牌/SKU 触发器与 URL 提取约束。
 * 复用约定：直接读取 schema 与 migration 文件做静态断言，不连接数据库。
 * 关键约束：触发器按 ref_type/ref_field 同步引用并在删除与空图集时清空关系；函数撤销 PUBLIC 仅授 service_role。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const SCHEMA = 'packages/database/schema/0026_file_relation_entity_sync.sql'
const MIGRATION = 'packages/database/migrations/0073_file_relation_entity_sync.sql'
const POST_SCHEMA = 'packages/database/schema/0027_post_file_relation_sync.sql'
const POST_MIGRATION = 'packages/database/migrations/0074_post_file_relation_sync.sql'

describe('文件引用同步触发器', () => {
    it('schema 与 migration 两套文件逐字同步', () => {
        expect(read(SCHEMA)).toBe(read(MIGRATION))
    })

    it('覆盖商品、分类、品牌与 SKU 的增改删触发器', () => {
        const sql = read(SCHEMA)
        for (const name of [
            'trg_product_file_relations',
            'trg_product_category_file_relations',
            'trg_product_brand_file_relations',
            'trg_product_sku_file_relations',
        ]) {
            expect(sql).toContain(`DROP TRIGGER IF EXISTS ${name} ON`)
            expect(sql).toContain(`CREATE TRIGGER ${name}`)
        }
        expect(sql).toContain('AFTER INSERT OR UPDATE OR DELETE ON cbos.products')
        expect(sql).toContain('AFTER INSERT OR UPDATE OR DELETE ON cbos.product_categories')
        expect(sql).toContain('AFTER INSERT OR UPDATE OR DELETE ON cbos.product_brands')
        expect(sql).toContain('AFTER INSERT OR UPDATE OR DELETE ON cbos.product_skus')
    })

    it('按字段调用引用同步并在删除时清空关系', () => {
        const sql = read(SCHEMA)
        expect(sql).toContain("'spu', NEW.id, 'cover'")
        expect(sql).toContain("'spu', NEW.id, 'images'")
        expect(sql).toContain("'spu', NEW.id, 'details'")
        expect(sql).toContain("'product_category', NEW.id, 'image'")
        expect(sql).toContain("'product_brand', NEW.id, 'image'")
        expect(sql).toContain("'product_sku', NEW.id, 'image'")
        expect(sql).toContain("IF TG_OP = 'DELETE' THEN")
        expect(sql).toContain("ARRAY[]::text[]")
    })

    it('提取富文本与图集 URL 并限制长度与数量', () => {
        const sql = read(SCHEMA)
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public._file_urls_from_text(p_text text)')
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public._file_urls_from_images(p_images jsonb)')
        expect(sql).toContain('LIMIT 200')
        expect(sql).toContain('length(matched.url) <= 1024')
        expect(sql).toContain("jsonb_typeof(p_images) = 'array'")
        expect(sql).toContain('^https?://\\S+$')
    })

    it('函数撤销 PUBLIC 仅授 service_role', () => {
        const sql = read(SCHEMA)
        for (const signature of [
            '_file_urls_from_text(text)',
            '_file_urls_from_images(jsonb)',
            'sync_product_file_relations()',
            'sync_product_category_file_relations()',
            'sync_product_brand_file_relations()',
            'sync_product_sku_file_relations()',
        ]) {
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
    })

    it('内容正文触发器按 URL 同步 post/content 引用并在删除或清空时移除', () => {
        expect(read(POST_SCHEMA)).toBe(read(POST_MIGRATION))
        const sql = read(POST_SCHEMA)
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.sync_post_file_relations()')
        expect(sql).toContain('AFTER INSERT OR UPDATE OF content OR DELETE ON cbos.posts')
        expect(sql).toContain("PERFORM public.file_relation_sync(NEW.tenant_id, 'post', NEW.id, 'content', public._file_urls_from_text(NEW.content));")
        expect(sql).toContain("IF TG_OP = 'DELETE' THEN")
        expect(sql).toContain("public.file_relation_sync(OLD.tenant_id, 'post', OLD.id, 'content', ARRAY[]::text[])")
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.sync_post_file_relations() FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.sync_post_file_relations() TO service_role;')
    })
})
