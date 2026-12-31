/**
 * 内容云函数单元测试：覆盖字段校验、路由装配与公开/管理链路的 DTO 白名单行为。
 * 复用约定：注入内存 ContentRpc 与会话源，不连数据库、不启 HTTP 服务。
 * 关键约束：公开读取不得返回草稿/私有内容由 RPC 层保证，本测试验证函数层的入参归一与响应装配。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ContentFunctionConfig } from '../cloudfunctions/content/lib/config'
import type { ContentRpc } from '../cloudfunctions/content/lib/rpc'
import type { SiteRpc } from '../cloudfunctions/content/lib/sites/rpc'
import type { SiteStorage } from '../cloudfunctions/content/lib/sites/storage'
import { assertPostTypeRegistered } from '../cloudfunctions/content/lib/post-type-registry'
import { ContentRequestError } from '../cloudfunctions/content/lib/response'
import { buildRoutes } from '../cloudfunctions/content/routes'
import {
    adminGetSchema,
    adminListSchema,
    detailSchema,
    listSchema,
    parseBody,
    termUpsertSchema,
    upsertSchema,
} from '../cloudfunctions/content/routes/fields'

const PUBLIC_ID = '00000000-0000-4000-8000-000000000001'

function createRpc(): ContentRpc {
    return {
        publicList: async () => [
            {
                id: 1,
                publicId: PUBLIC_ID,
                slug: 'hello',
                title: '你好',
                excerpt: '摘要',
                publishedAt: '2026-01-01T00:00:00Z',
            },
        ],
        publicDetail: async () => ({
            id: 1,
            publicId: PUBLIC_ID,
            slug: 'hello',
            title: '你好',
            excerpt: '摘要',
            publishedAt: '2026-01-01T00:00:00Z',
            content: '正文',
        }),
        publicTerms: async () => [{ id: 1, name: '分类', slug: 'cat', count: 1 }],
        adminList: async () => ({
            items: [
                {
                    id: 1,
                    publicId: PUBLIC_ID,
                    slug: 'hello',
                    title: '你好',
                    excerpt: '摘要',
                    publishedAt: null,
                    status: 'published',
                    visibility: 'public',
                    thumbnail: '',
                    categories: ['分类'],
                    updatedAt: '2026-01-01T00:00:00Z',
                },
            ],
            total: 1,
        }),
        adminGet: async () => ({
            id: 1,
            publicId: PUBLIC_ID,
            slug: 'hello',
            title: '你好',
            excerpt: '摘要',
            publishedAt: null,
            status: 'published',
            visibility: 'public',
            categories: ['分类'],
            updatedAt: '2026-01-01T00:00:00Z',
            content: '正文',
            meta: { source: 'test' },
            termIds: [3, 7],
        }),
        adminUpsert: async () => ({ id: 1, publicId: PUBLIC_ID }),
        adminDelete: async () => 1,
        adminPublish: async () => 1,
        adminTerms: async () => [{ id: 1, name: '分类', slug: 'cat', count: 1 }],
        adminTermUpsert: async () => 1,
        adminTermDelete: async () => 1,
        menuPublicList: async () => [
            {
                id: 1,
                title: '仪表盘',
                path: '/',
                permission: '',
                icon: '',
                groupKey: 'overview',
                groupTitle: '概览',
                groupOrder: 10,
                order: 10,
                parentId: null,
            },
        ],
        menuAdminList: async () => [
            {
                id: 1,
                title: '仪表盘',
                path: '/',
                permission: '',
                icon: '',
                groupKey: 'overview',
                groupTitle: '概览',
                groupOrder: 10,
                order: 10,
                parentId: null,
            },
        ],
        postTypeList: async () => [],
        carouselPublicList: async () => [],
    }
}

describe('字段校验', () => {
    it('列表入参补默认值并校验分页上限', () => {
        expect(parseBody(listSchema, { rawBody: '{}' })).toMatchObject({ postType: 'post', limit: 20, offset: 0 })
        expect(() => parseBody(listSchema, { rawBody: '{"limit":999}' })).toThrow(ContentRequestError)
    })

    it('写入入参校验标题必填与枚举', () => {
        expect(() => parseBody(upsertSchema, { rawBody: '{"slug":"123","title":""}' })).toThrow(ContentRequestError)
        expect(() => parseBody(upsertSchema, { rawBody: '{"slug":"123","title":"b","status":"bad"}' })).toThrow(
            ContentRequestError,
        )
        expect(parseBody(upsertSchema, { rawBody: '{"slug":"123","title":"b"}' })).toMatchObject({
            status: 'draft',
            visibility: 'public',
        })
    })

    it('写入入参要求标识为 1-80 位纯数字', () => {
        expect(parseBody(upsertSchema, { rawBody: '{"slug":"123456","title":"b"}' })).toMatchObject({
            slug: '123456',
        })
        expect(() => parseBody(upsertSchema, { rawBody: '{"slug":"story-005","title":"b"}' })).toThrow(
            ContentRequestError,
        )
        expect(() => parseBody(upsertSchema, { rawBody: '{"slug":"","title":"b"}' })).toThrow(ContentRequestError)
        expect(() =>
            parseBody(upsertSchema, { rawBody: JSON.stringify({ slug: '1'.repeat(81), title: 'b' }) }),
        ).toThrow(ContentRequestError)
    })

    it('写入入参校验分类标签 id 列表并默认空数组', () => {
        expect(parseBody(upsertSchema, { rawBody: '{"slug":"123","title":"b"}' })).toMatchObject({ termIds: [] })
        expect(parseBody(upsertSchema, { rawBody: '{"slug":"123","title":"b","termIds":[3,7]}' })).toMatchObject({
            termIds: [3, 7],
        })
        expect(() => parseBody(upsertSchema, { rawBody: '{"slug":"123","title":"b","termIds":[0]}' })).toThrow(
            ContentRequestError,
        )
        expect(() => parseBody(upsertSchema, { rawBody: '{"slug":"123","title":"b","termIds":["x"]}' })).toThrow(
            ContentRequestError,
        )
        expect(() =>
            parseBody(upsertSchema, {
                rawBody: JSON.stringify({
                    slug: '123',
                    title: 'b',
                    termIds: Array.from({ length: 101 }, (_, i) => i + 1),
                }),
            }),
        ).toThrow(ContentRequestError)
    })

    it('写入入参校验封面地址协议并默认空字符串', () => {
        expect(parseBody(upsertSchema, { rawBody: '{"slug":"123","title":"b"}' })).toMatchObject({ thumbnail: '' })
        expect(
            parseBody(upsertSchema, {
                rawBody: '{"slug":"123","title":"b","thumbnail":"https://cdn.example.com/a.png"}',
            }),
        ).toMatchObject({ thumbnail: 'https://cdn.example.com/a.png' })
        expect(() =>
            parseBody(upsertSchema, {
                rawBody: '{"slug":"123","title":"b","thumbnail":"javascript:alert(1)"}',
            }),
        ).toThrow(ContentRequestError)
    })

    it('管理列表入参补分页默认值并校验上限', () => {
        expect(parseBody(adminListSchema, { rawBody: '{}' })).toMatchObject({
            postType: 'post',
            page: 1,
            pageSize: 100,
        })
        expect(parseBody(adminListSchema, { rawBody: '{"keyword":" 标题 ","categoryId":3}' })).toMatchObject({
            keyword: '标题',
            categoryId: 3,
        })
        expect(parseBody(adminListSchema, { rawBody: '{"sort":"title_asc"}' })).toMatchObject({ sort: 'title_asc' })
        expect(() => parseBody(adminListSchema, { rawBody: '{"sort":"updated_desc"}' })).toThrow(ContentRequestError)
        expect(() => parseBody(adminListSchema, { rawBody: '{"page":0}' })).toThrow(ContentRequestError)
        expect(() => parseBody(adminListSchema, { rawBody: '{"pageSize":101}' })).toThrow(ContentRequestError)
        expect(() => parseBody(adminListSchema, { rawBody: '{"categoryId":0}' })).toThrow(ContentRequestError)
        expect(() => parseBody(adminListSchema, { rawBody: JSON.stringify({ keyword: 'a'.repeat(101) }) })).toThrow(
            ContentRequestError,
        )
    })

    it('管理详情按不可变 publicId 查询且不接受空值或数字 id', () => {
        expect(parseBody(adminGetSchema, { rawBody: JSON.stringify({ publicId: PUBLIC_ID }) })).toEqual({
            publicId: PUBLIC_ID,
        })
        expect(() => parseBody(adminGetSchema, { rawBody: '{"publicId":""}' })).toThrow(ContentRequestError)
        expect(() => parseBody(adminGetSchema, { rawBody: '{"id":1}' })).toThrow(ContentRequestError)
    })

    it('公开详情按不可变 publicId 查询且不接受空值', () => {
        expect(parseBody(detailSchema, { rawBody: JSON.stringify({ publicId: PUBLIC_ID }) })).toEqual({
            postType: 'post',
            publicId: PUBLIC_ID,
        })
        expect(() => parseBody(detailSchema, { rawBody: '{"publicId":""}' })).toThrow(ContentRequestError)
    })

    it('内容类型字段校验格式，注册校验由路由注册表负责', () => {
        expect(parseBody(upsertSchema, { rawBody: '{"postType":"menu","slug":"123","title":"b"}' })).toMatchObject({
            postType: 'menu',
        })
        expect(parseBody(listSchema, { rawBody: '{"postType":"unknown_type"}' })).toMatchObject({
            postType: 'unknown_type',
        })
        expect(() => parseBody(listSchema, { rawBody: '{"postType":"Bad-Type"}' })).toThrow(ContentRequestError)
        expect(() => assertPostTypeRegistered(new Map(), 'unknown_type')).toThrow(ContentRequestError)
    })

    it('分类入参校验标识格式与必填名称', () => {
        expect(
            parseBody(termUpsertSchema, { rawBody: '{"taxonomy":"category","name":"新闻","slug":"news"}' }),
        ).toMatchObject({ taxonomy: 'category', name: '新闻', slug: 'news' })
        expect(() =>
            parseBody(termUpsertSchema, { rawBody: '{"taxonomy":"category","name":"","slug":"news"}' }),
        ).toThrow(ContentRequestError)
        expect(() =>
            parseBody(termUpsertSchema, { rawBody: '{"taxonomy":"category","name":"新闻","slug":"Bad Slug"}' }),
        ).toThrow(ContentRequestError)
    })
})

describe('路由装配', () => {
    it('公开面、管理面、内容类型、分类管理、轮播与静态站点域共三十八条端点全部装配', () => {
        const routes = buildRoutes(
            createRpc(),
            {
                notifyUnpublish: async (): Promise<void> => undefined,
            },
            {
                rpc: {} as SiteRpc,
                storage: {} as SiteStorage,
                config: {} as ContentFunctionConfig,
            },
        )
        expect(routes).toHaveLength(38)
        expect(routes.filter((route) => route.method === 'POST')).toHaveLength(38)
        expect(routes.some((route) => route.method === 'GET')).toBe(false)
        expect(routes.map((route) => route.path)).toContain('/sites/current')
        expect(routes.map((route) => route.path)).toContain('/sites/builds/preview')
        expect(routes.map((route) => route.path)).toContain('/sites/contents/preview')
        expect(routes.map((route) => route.path)).toContain('/public/list')
        expect(routes.map((route) => route.path)).toContain('/public/query')
        expect(routes.map((route) => route.path)).toContain('/admin/upsert')
        expect(routes.map((route) => route.path)).toContain('/admin/menus')
        expect(routes.map((route) => route.path)).toContain('/admin/post-types')
        expect(routes.map((route) => route.path)).toContain('/public/post-types')
        expect(routes.map((route) => route.path)).toContain('/admin/term/upsert')
        expect(routes.map((route) => route.path)).toContain('/admin/term/delete')
        expect(routes.map((route) => route.path)).toContain('/public/carousel')
    })
})

describe('分类标签关联与封面元数据 SQL 一致性', () => {
    const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
    const LEGACY_UPSERT_SIGNATURE =
        'content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text, jsonb)'
    const UPSERT_SIGNATURE =
        'content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text, jsonb, text)'

    it('0152 迁移含 termIds 读取、p_term_ids 写入与当时的权限签名', () => {
        const migration = read('packages/database/migrations/0152_content_terms.sql')
        expect(migration).toContain("'termIds'")
        expect(migration).toContain('p_term_ids jsonb')
        expect(migration).toContain('cbos.term_relationships')
        expect(migration).toContain(`REVOKE ALL ON FUNCTION public.${LEGACY_UPSERT_SIGNATURE}`)
        expect(migration).toContain(`GRANT EXECUTE ON FUNCTION public.${LEGACY_UPSERT_SIGNATURE}`)
        expect(migration).toContain(
            'DROP FUNCTION IF EXISTS public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text);',
        )
    })

    it('schema 与 0165 迁移都含封面元数据读写与最新权限签名', () => {
        const schema = read('packages/database/schema/0005_content_rpc.sql')
        const migration = read('packages/database/migrations/0165_post_thumbnail_meta.sql')
        for (const sql of [schema, migration]) {
            expect(sql).toContain("'thumbnail'")
            expect(sql).toContain("m.meta_key = 'thumbnail'")
            expect(sql).toContain('p_thumbnail text DEFAULT')
            expect(sql).toContain('cbos.postmeta')
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${UPSERT_SIGNATURE}`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${UPSERT_SIGNATURE}`)
        }
        expect(read('packages/database/migrations/0166_drop_legacy_upsert_rpc.sql')).toContain(
            `DROP FUNCTION IF EXISTS public.${LEGACY_UPSERT_SIGNATURE};`,
        )
    })

    it('schema 与 0167 迁移都含后台列表分类与发布时间字段', () => {
        const schema = read('packages/database/schema/0005_content_rpc.sql')
        const migration = read('packages/database/migrations/0167_admin_list_meta.sql')
        for (const sql of [schema, migration]) {
            expect(sql).toContain("'categories'")
            expect(sql).toContain('cbos.term_relationships')
            expect(sql).toContain("tt.taxonomy = 'category'")
            expect(sql).toContain("'publishedAt'")
            expect(sql).toContain('p.published_at IS NULL')
        }
    })

    it('schema 与 0168 迁移含列表筛选参数', () => {
        const schema = read('packages/database/schema/0005_content_rpc.sql')
        const migration = read('packages/database/migrations/0168_admin_list_filters.sql')
        for (const sql of [schema, migration]) {
            expect(sql).toContain('p_keyword text DEFAULT')
            expect(sql).toContain('p_category_id bigint DEFAULT 0')
            expect(sql).toContain('position(lower(btrim(p_keyword)) IN lower(p.title))')
        }
        expect(migration).toContain(
            'REVOKE ALL ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer, text, bigint)',
        )
        expect(migration).toContain(
            'GRANT EXECUTE ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer, text, bigint)',
        )
        expect(migration).toContain(
            'DROP FUNCTION IF EXISTS public.content_admin_list(bigint, text, text, integer, integer);',
        )
    })

    it('schema 与 0169 迁移含列表排序参数与最新权限签名', () => {
        const schema = read('packages/database/schema/0005_content_rpc.sql')
        const migration = read('packages/database/migrations/0169_admin_list_sort.sql')
        for (const sql of [schema, migration]) {
            expect(sql).toContain('p_sort text DEFAULT')
            expect(sql).toContain("CASE WHEN p_sort = 'title_asc'")
            expect(sql).toContain("CASE WHEN p_sort = 'time_desc'")
            expect(sql).toContain(
                'REVOKE ALL ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer, text, bigint, text)',
            )
            expect(sql).toContain(
                'GRANT EXECUTE ON FUNCTION public.content_admin_list(bigint, text, text, integer, integer, text, bigint, text)',
            )
        }
        expect(migration).toContain(
            'DROP FUNCTION IF EXISTS public.content_admin_list(bigint, text, text, integer, integer, text, bigint);',
        )
    })
})
