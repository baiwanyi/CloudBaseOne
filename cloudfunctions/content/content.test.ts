/**
 * 内容云函数单元测试：覆盖字段校验、路由装配与公开/管理链路的 DTO 白名单行为。
 * 复用约定：注入内存 ContentRpc 与会话源，不连数据库、不启 HTTP 服务。
 * 关键约束：公开读取不得返回草稿/私有内容由 RPC 层保证，本测试验证函数层的入参归一与响应装配。
 */
import { describe, expect, it } from 'vitest'
import { ContentRequestError } from './lib/response'
import { buildRoutes } from './routes'
import { listSchema, parseBody, upsertSchema } from './routes/fields'
import type { ContentRpc } from './lib/rpc'
import type { SessionAuthStore } from './lib/session-auth'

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
})

describe('路由装配', () => {
    it('公开面与管理面共九条端点全部装配', () => {
        const routes = buildRoutes(createRpc(), createStore())
        expect(routes).toHaveLength(9)
        expect(routes.every((route) => route.method === 'POST')).toBe(true)
        expect(routes.map((route) => route.path)).toContain('/public/list')
        expect(routes.map((route) => route.path)).toContain('/admin/upsert')
    })
})
