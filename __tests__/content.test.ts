/**
 * 内容云函数单元测试：覆盖字段校验、路由装配与公开/管理链路的 DTO 白名单行为。
 * 复用约定：注入内存 ContentRpc 与会话源，不连数据库、不启 HTTP 服务。
 * 关键约束：公开读取不得返回草稿/私有内容由 RPC 层保证，本测试验证函数层的入参归一与响应装配。
 */
import { describe, expect, it } from 'vitest'
import type { ContentFunctionConfig } from '../cloudfunctions/content/lib/config'
import type { ContentRpc } from '../cloudfunctions/content/lib/rpc'
import type { SessionAuthStore } from '../cloudfunctions/content/lib/session-auth'
import type { SiteRpc } from '../cloudfunctions/content/lib/sites/rpc'
import type { SiteStorage } from '../cloudfunctions/content/lib/sites/storage'
import type { ContentStorage } from '../cloudfunctions/content/lib/storage'
import { ContentRequestError } from '../cloudfunctions/content/lib/response'
import { buildRoutes } from '../cloudfunctions/content/routes'
import {
    adminGetSchema,
    adminListSchema,
    detailSchema,
    listSchema,
    mediaConfirmSchema,
    mediaListSchema,
    mediaPresignSchema,
    mediaSignSchema,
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
        }),
        adminUpsert: async () => ({ id: 1, publicId: PUBLIC_ID }),
        adminDelete: async () => 1,
        adminPublish: async () => 1,
        adminTerms: async () => [{ id: 1, name: '分类', slug: 'cat', count: 1 }],
        adminTermUpsert: async () => 1,
        adminTermDelete: async () => 1,
        mediaList: async () => ({
            items: [
                {
                    id: 1,
                    fileKey: 'cms/a.png',
                    url: 'https://example.com/a.png',
                    mimeType: 'image/png',
                    sizeBytes: 100,
                    width: 10,
                    height: 10,
                    title: '图片',
                    uploadedBy: 'uid-1',
                    createdAt: '2026-01-01T00:00:00Z',
                },
            ],
            total: 1,
        }),
        mediaGet: async () => ({
            id: 1,
            fileKey: 'cms/a.png',
            url: 'https://example.com/a.png',
            mimeType: 'image/png',
            sizeBytes: 100,
            width: 10,
            height: 10,
            title: '图片',
            uploadedBy: 'uid-1',
            createdAt: '2026-01-01T00:00:00Z',
        }),
        mediaRegister: async () => 1,
        mediaUpdate: async () => 1,
        mediaDelete: async () => ({ id: 1, fileKey: 'cms/a.png' }),
        listUploadRelations: async () => [],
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
    }
}

function createStorage(): ContentStorage {
    return {
        createSignedUrl: async () => 'https://example.com/signed',
        createSignedUploadUrl: async () => ({ signedUrl: 'https://example.com/upload', token: 'tok' }),
        info: async () => 100,
        readObjectHeadTail: async () => ({ head: new Uint8Array(32), tail: new Uint8Array(64), size: 100 }),
        remove: async () => undefined,
        listPaths: async () => [],
        cleanupOrphans: async () => ({ scanned: 0, orphans: [], deleted: [], isTruncated: false }),
    }
}

function createStore(): SessionAuthStore {
    return {
        getSession: async () => null,
        readPermissions: async () => [],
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

    it('内容类型仅接受注册表内已注册键', () => {
        expect(parseBody(upsertSchema, { rawBody: '{"postType":"menu","slug":"a","title":"b"}' })).toMatchObject({
            postType: 'menu',
        })
        expect(() => parseBody(listSchema, { rawBody: '{"postType":"unknown_type"}' })).toThrow(ContentRequestError)
        expect(() => parseBody(listSchema, { rawBody: '{"postType":"Bad-Type"}' })).toThrow(ContentRequestError)
    })

    it('媒体列表支持按上传者筛选并补默认分页', () => {
        expect(parseBody(mediaListSchema, { rawBody: '{}' })).toMatchObject({ limit: 20, offset: 0 })
        expect(parseBody(mediaListSchema, { rawBody: '{"uploadedBy":"uid-1"}' })).toMatchObject({ uploadedBy: 'uid-1' })
    })

    it('预签名入参校验 md5、白名单 MIME 与大小上限', () => {
        const valid =
            '{"fileName":"a.png","md5":"0123456789abcdef0123456789abcdef","mimeType":"image/png","sizeBytes":100}'
        expect(parseBody(mediaPresignSchema, { rawBody: valid })).toMatchObject({ fileName: 'a.png', sizeBytes: 100 })
        expect(() =>
            parseBody(mediaPresignSchema, { rawBody: valid.replace('0123456789abcdef0123456789abcdef', 'BAD') }),
        ).toThrow(ContentRequestError)
        expect(() => parseBody(mediaPresignSchema, { rawBody: valid.replace('image/png', 'image/svg+xml') })).toThrow(
            ContentRequestError,
        )
        expect(() =>
            parseBody(mediaPresignSchema, { rawBody: valid.replace('"sizeBytes":100', '"sizeBytes":10485761') }),
        ).toThrow(ContentRequestError)
    })

    it('确认入参校验白名单与大小上限，预览签名有效期不超过 900 秒', () => {
        const valid = '{"fileKey":"default/202612/a.png","originalName":"a.png","mimeType":"image/png","sizeBytes":100}'
        expect(parseBody(mediaConfirmSchema, { rawBody: valid })).toMatchObject({ width: 0, height: 0 })
        expect(() => parseBody(mediaConfirmSchema, { rawBody: valid.replace('image/png', 'application/pdf') })).toThrow(
            ContentRequestError,
        )
        expect(() => parseBody(mediaSignSchema, { rawBody: '{"id":1,"expiresInSeconds":901}' })).toThrow(
            ContentRequestError,
        )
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
    it('公开面、管理面、媒体面、菜单面、内容类型、分类管理与静态站点域共五十条端点全部装配', () => {
        const routes = buildRoutes(createRpc(), createStorage(), createStore(), 'https://cdn.example.com', {
            notifyUnpublish: async (): Promise<void> => undefined,
        }, {
            rpc: {} as SiteRpc, storage: {} as SiteStorage, config: {} as ContentFunctionConfig,
        })
        expect(routes).toHaveLength(50)
        expect(routes.filter((route) => route.method === 'POST')).toHaveLength(47)
        expect(routes.map((route) => route.path)).toContain('/sites/builds/preview')
        expect(routes.filter((route) => route.method === 'GET').map((route) => route.path)).toEqual([
            '/posts',
            '/post/:publicId',
            '/post/:publicId/comment',
        ])
        expect(routes.map((route) => route.path)).toContain('/public/list')
        expect(routes.map((route) => route.path)).toContain('/admin/upsert')
        expect(routes.map((route) => route.path)).toContain('/admin/media/presign')
        expect(routes.map((route) => route.path)).toContain('/admin/media/confirm')
        expect(routes.map((route) => route.path)).toContain('/admin/media/sign')
        expect(routes.map((route) => route.path)).toContain('/admin/media/relations')
        expect(routes.map((route) => route.path)).toContain('/admin/media/delete')
        expect(routes.map((route) => route.path)).not.toContain('/admin/media/register')
        expect(routes.map((route) => route.path)).toContain('/admin/menu/upsert')
        expect(routes.map((route) => route.path)).toContain('/admin/post-types')
        expect(routes.map((route) => route.path)).toContain('/public/post-types')
        expect(routes.map((route) => route.path)).toContain('/admin/term/upsert')
        expect(routes.map((route) => route.path)).toContain('/admin/term/delete')
    })
})
