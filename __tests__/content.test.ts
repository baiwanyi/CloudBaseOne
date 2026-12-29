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
    menuUpsertSchema,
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
        menuUpsert: async () => 1,
        menuDelete: async () => 1,
        postTypeList: async () => [],
        carouselPublicList: async () => [],
        carouselAdminList: async () => [],
        carouselMetaUpsert: async () => true,
        carouselReorder: async () => true,
    }
}

describe('字段校验', () => {
    it('列表入参补默认值并校验分页上限', () => {
        expect(parseBody(listSchema, { rawBody: '{}' })).toMatchObject({ postType: 'post', limit: 20, offset: 0 })
        expect(() => parseBody(listSchema, { rawBody: '{"limit":999}' })).toThrow(ContentRequestError)
    })

    it('写入入参校验标题必填与枚举', () => {
        expect(() => parseBody(upsertSchema, { rawBody: '{"slug":"a","title":""}' })).toThrow(ContentRequestError)
        expect(() => parseBody(upsertSchema, { rawBody: '{"slug":"a","title":"b","status":"bad"}' })).toThrow(
            ContentRequestError,
        )
        expect(parseBody(upsertSchema, { rawBody: '{"slug":"a","title":"b"}' })).toMatchObject({
            status: 'draft',
            visibility: 'public',
        })
    })

    it('写入入参校验分类标签 id 列表并默认空数组', () => {
        expect(parseBody(upsertSchema, { rawBody: '{"slug":"a","title":"b"}' })).toMatchObject({ termIds: [] })
        expect(
            parseBody(upsertSchema, { rawBody: '{"slug":"a","title":"b","termIds":[3,7]}' }),
        ).toMatchObject({ termIds: [3, 7] })
        expect(() =>
            parseBody(upsertSchema, { rawBody: '{"slug":"a","title":"b","termIds":[0]}' }),
        ).toThrow(ContentRequestError)
        expect(() =>
            parseBody(upsertSchema, { rawBody: '{"slug":"a","title":"b","termIds":["x"]}' }),
        ).toThrow(ContentRequestError)
        expect(() =>
            parseBody(upsertSchema, {
                rawBody: JSON.stringify({ slug: 'a', title: 'b', termIds: Array.from({ length: 101 }, (_, i) => i + 1) }),
            }),
        ).toThrow(ContentRequestError)
    })

    it('管理列表入参补分页默认值并校验上限', () => {
        expect(parseBody(adminListSchema, { rawBody: '{}' })).toMatchObject({
            postType: 'post',
            page: 1,
            pageSize: 100,
        })
        expect(() => parseBody(adminListSchema, { rawBody: '{"page":0}' })).toThrow(ContentRequestError)
        expect(() => parseBody(adminListSchema, { rawBody: '{"pageSize":101}' })).toThrow(ContentRequestError)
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
        expect(parseBody(upsertSchema, { rawBody: '{"postType":"menu","slug":"a","title":"b"}' })).toMatchObject({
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

    it('菜单入参校验路径格式与分组信息', () => {
        expect(() =>
            parseBody(menuUpsertSchema, {
                rawBody: '{"title":"菜单","path":"bad","groupKey":"g","groupTitle":"分组"}',
            }),
        ).toThrow(ContentRequestError)
        expect(
            parseBody(menuUpsertSchema, {
                rawBody: '{"title":"菜单","path":"/demo","groupKey":"g","groupTitle":"分组"}',
            }),
        ).toMatchObject({ groupOrder: 0, order: 0 })
    })
})

describe('路由装配', () => {
    it('公开面、管理面、菜单面、内容类型、分类管理、轮播与静态站点域共四十七条端点全部装配', () => {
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
        expect(routes).toHaveLength(47)
        expect(routes.filter((route) => route.method === 'POST')).toHaveLength(44)
        expect(routes.map((route) => route.path)).toContain('/sites/builds/preview')
        expect(routes.filter((route) => route.method === 'GET').map((route) => route.path)).toEqual([
            '/posts',
            '/post/:publicId',
            '/post/:publicId/comment',
        ])
        expect(routes.map((route) => route.path)).toContain('/public/list')
        expect(routes.map((route) => route.path)).toContain('/public/query')
        expect(routes.map((route) => route.path)).toContain('/admin/upsert')
        expect(routes.map((route) => route.path)).toContain('/admin/menu/upsert')
        expect(routes.map((route) => route.path)).toContain('/admin/post-types')
        expect(routes.map((route) => route.path)).toContain('/public/post-types')
        expect(routes.map((route) => route.path)).toContain('/admin/term/upsert')
        expect(routes.map((route) => route.path)).toContain('/admin/term/delete')
        expect(routes.map((route) => route.path)).toContain('/public/carousel')
        expect(routes.map((route) => route.path)).toContain('/admin/carousel/list')
        expect(routes.map((route) => route.path)).toContain('/admin/carousel/meta')
        expect(routes.map((route) => route.path)).toContain('/admin/carousel/reorder')
    })
})

describe('分类标签关联 SQL 一致性', () => {
    const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
    const UPSERT_SIGNATURE =
        'content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text, jsonb)'

    it('schema 与 0152 迁移都含 termIds 读取、p_term_ids 写入与权限签名', () => {
        const schema = read('packages/database/schema/0005_content_rpc.sql')
        const migration = read('packages/database/migrations/0152_content_terms.sql')
        for (const sql of [schema, migration]) {
            expect(sql).toContain("'termIds'")
            expect(sql).toContain('p_term_ids jsonb')
            expect(sql).toContain('cbos.term_relationships')
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${UPSERT_SIGNATURE}`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${UPSERT_SIGNATURE}`)
        }
        expect(migration).toContain(
            'DROP FUNCTION IF EXISTS public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text);',
        )
    })
})
