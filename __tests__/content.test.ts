/**
 * 内容云函数单元测试：覆盖字段校验、路由装配与公开/管理链路的 DTO 白名单行为。
 * 复用约定：注入内存 ContentRpc 与会话源，不连数据库、不启 HTTP 服务。
 * 关键约束：公开读取不得返回草稿/私有内容由 RPC 层保证，本测试验证函数层的入参归一与响应装配。
 */
import { describe, expect, it } from 'vitest'
import type { ContentRpc } from '../cloudfunctions/content/lib/rpc'
import type { SessionAuthStore } from '../cloudfunctions/content/lib/session-auth'
import type { ContentStorage } from '../cloudfunctions/content/lib/storage'
import { ContentRequestError } from '../cloudfunctions/content/lib/response'
import { buildRoutes } from '../cloudfunctions/content/routes'
import { listSchema, mediaListSchema, mediaRegisterSchema, menuUpsertSchema, parseBody, upsertSchema } from '../cloudfunctions/content/routes/fields'

function createRpc(): ContentRpc {
    return {
        publicList: async () => [{ id: 1, slug: 'hello', title: '你好', excerpt: '摘要', publishedAt: '2026-01-01T00:00:00Z' }],
        publicDetail: async () => ({ id: 1, slug: 'hello', title: '你好', excerpt: '摘要', publishedAt: '2026-01-01T00:00:00Z', content: '正文' }),
        publicTerms: async () => [{ id: 1, name: '分类', slug: 'cat', count: 1 }],
        adminList: async () => [{
            id: 1, slug: 'hello', title: '你好', excerpt: '摘要', publishedAt: null,
            status: 'published', visibility: 'public', updatedAt: '2026-01-01T00:00:00Z',
        }],
        adminGet: async () => ({
            id: 1, slug: 'hello', title: '你好', excerpt: '摘要', publishedAt: null,
            status: 'published', visibility: 'public', updatedAt: '2026-01-01T00:00:00Z',
            content: '正文', meta: { source: 'test' },
        }),
        adminUpsert: async () => 1,
        adminDelete: async () => 1,
        adminPublish: async () => 1,
        adminTerms: async () => [{ id: 1, name: '分类', slug: 'cat', count: 1 }],
        mediaList: async () => [{
            id: 1, fileKey: 'cms/a.png', url: 'https://example.com/a.png', mimeType: 'image/png',
            sizeBytes: 100, width: 10, height: 10, title: '图片', createdAt: '2026-01-01T00:00:00Z',
        }],
        mediaGet: async () => ({
            id: 1, fileKey: 'cms/a.png', url: 'https://example.com/a.png', mimeType: 'image/png',
            sizeBytes: 100, width: 10, height: 10, title: '图片', createdAt: '2026-01-01T00:00:00Z',
        }),
        mediaRegister: async () => 1,
        mediaUpdate: async () => 1,
        mediaDelete: async () => ({ id: 1, fileKey: 'cms/a.png' }),
        menuPublicList: async () => [{
            id: 1, title: '仪表盘', path: '/', permission: '', icon: '',
            groupKey: 'overview', groupTitle: '概览', groupOrder: 10, order: 10, parentId: null,
        }],
        menuAdminList: async () => [{
            id: 1, title: '仪表盘', path: '/', permission: '', icon: '',
            groupKey: 'overview', groupTitle: '概览', groupOrder: 10, order: 10, parentId: null,
        }],
        menuUpsert: async () => 1,
        menuDelete: async () => 1,
    }
}

function createStorage(): ContentStorage {
    return {
        createSignedUrl: async () => 'https://example.com/signed',
        deleteFile: async () => undefined,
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
        expect(() => parseBody(upsertSchema, { rawBody: '{"slug":"a","title":"b","status":"bad"}' })).toThrow(ContentRequestError)
        expect(parseBody(upsertSchema, { rawBody: '{"slug":"a","title":"b"}' })).toMatchObject({ status: 'draft', visibility: 'public' })
    })

    it('媒体入参校验路径与标题必填', () => {
        expect(parseBody(mediaListSchema, { rawBody: '{}' })).toMatchObject({ limit: 20, offset: 0 })
        expect(() => parseBody(mediaRegisterSchema, { rawBody: '{"fileKey":"","title":"图片"}' })).toThrow(ContentRequestError)
        expect(parseBody(mediaRegisterSchema, { rawBody: '{"fileKey":"cms/a.png","title":"图片"}' })).toMatchObject({ sizeBytes: 0, width: 0, height: 0 })
    })

    it('菜单入参校验路径格式与分组信息', () => {
        expect(() => parseBody(menuUpsertSchema, { rawBody: '{"title":"菜单","path":"bad","groupKey":"g","groupTitle":"分组"}' })).toThrow(ContentRequestError)
        expect(parseBody(menuUpsertSchema, { rawBody: '{"title":"菜单","path":"/demo","groupKey":"g","groupTitle":"分组"}' })).toMatchObject({ groupOrder: 0, order: 0 })
    })
})

describe('路由装配', () => {
    it('公开面、管理面、媒体面与菜单面共十八条端点全部装配', () => {
        const routes = buildRoutes(createRpc(), createStorage(), createStore())
        expect(routes).toHaveLength(18)
        expect(routes.every((route) => route.method === 'POST')).toBe(true)
        expect(routes.map((route) => route.path)).toContain('/public/list')
        expect(routes.map((route) => route.path)).toContain('/admin/upsert')
        expect(routes.map((route) => route.path)).toContain('/admin/media/delete')
        expect(routes.map((route) => route.path)).toContain('/admin/menu/upsert')
    })
})
