-- ============================================================================
-- 0013_customer_story_category_seed：登录轮播使用的「客户故事」分类种子。
-- 约定：分类为 cbos.term_taxonomy(taxonomy='category')，slug 固定为 story；轮播文章为 post。
-- 幂等：terms 按 (tenant_id, slug) 冲突更新，term_taxonomy 按 (tenant_id, term_id, taxonomy) 冲突更新。
-- ============================================================================

INSERT INTO cbos.terms (tenant_id, name, slug)
VALUES (1, '客户故事', 'story')
ON CONFLICT (tenant_id, slug) DO UPDATE
    SET name = EXCLUDED.name,
        updated_at = NOW();

INSERT INTO cbos.term_taxonomy (tenant_id, term_id, taxonomy, description)
SELECT 1, t.id, 'category', '登录页轮播展示的客户故事'
FROM cbos.terms AS t
WHERE t.tenant_id = 1 AND t.slug = 'story'
ON CONFLICT (tenant_id, term_id, taxonomy) DO UPDATE
    SET description = EXCLUDED.description;
