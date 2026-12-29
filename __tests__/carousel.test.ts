/**
 * 登录轮播测试：覆盖路由装配、链接协议校验、RPC 结果与 SQL/种子同步契约。
 * 复用约定：注入内存 ContentRpc 直接调用路由 handler，不连接数据库与云函数网关。
 * 关键约束：禁止 javascript:/data: 等危险跳转协议；schema 与增量迁移必须保持同一套 RPC 定义。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { CarouselMetaInput, CarouselStoryItem } from '@packages/contracts'
import { STORY_CATEGORY_SLUG } from '@packages/contracts'
import type { ContentRpc } from '../cloudfunctions/content/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError } from '../cloudfunctions/content/lib/response'
import { createContentScope, type ContentScope } from '../cloudfunctions/content/middleware/context'
import { createCarouselRoutes } from '../cloudfunctions/content/routes/carousel'

const NOW = 1_800_000_000_000

function makeContext(rawBody: string): RouteContext<ContentScope> {
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-carousel',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/content/public/carousel',
        path: '/content/public/carousel',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: 0,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
    const scope = createContentScope({ requestId: 'req-carousel', startedAt: NOW })
    scope.tenantId = 1
    return { request, scope, params: {} }
}

function makeRpc(overrides: Partial<ContentRpc> = {}): ContentRpc {
    const item: CarouselStoryItem = {
        id: 1,
        publicId: '00000000-0000-4000-8000-000000000001',
        title: '不写一行后端代码，WorkBuddy 把想法直接变成可访问的应用',
        description: '借助 CloudBase 自动开启独立环境',
        publishedAt: '2026-01-01T00:00:00Z',
        imageUrl: 'https://cdn.example.com/cover.png',
        linkUrl: '/content/posts',
        linkLabel: '查看案例',
        badge: '客户故事',
        emphasisText: 'WorkBuddy',
        authorName: '@WorkBuddy',
        authorAvatarUrl: '',
    }
    return {
        publicList: async () => [],
        publicDetail: async () => null,
        publicTerms: async () => [],
        adminList: async () => ({ items: [], total: 0 }),
        adminGet: async () => null,
        adminUpsert: async () => null,
        adminDelete: async () => null,
        adminPublish: async () => null,
        adminTerms: async () => [],
        adminTermUpsert: async () => null,
        adminTermDelete: async () => null,
        menuPublicList: async () => [],
        menuAdminList: async () => [],
        menuUpsert: async () => null,
        menuDelete: async () => null,
        postTypeList: async () => [],
        carouselPublicList: async () => [item],
        carouselAdminList: async () => [],
        carouselMetaUpsert: async () => true,
        carouselReorder: async () => true,
        ...overrides,
    }
}

const VALID_META: CarouselMetaInput = {
    postId: 1,
    imageUrl: 'https://cdn.example.com/cover.png',
    imageFileId: 9,
    linkUrl: '/content/posts',
    linkLabel: '查看案例',
    badge: '客户故事',
    emphasisText: 'WorkBuddy',
    authorName: '@WorkBuddy',
    authorAvatarUrl: '',
    sortOrder: 10,
}

describe('登录轮播路由', () => {
    it('装配 1 条公开读取与 3 条管理写入端点', () => {
        const routes = createCarouselRoutes(makeRpc())
        expect(routes.map((route) => `${route.method} ${route.path}`)).toEqual([
            'POST /public/carousel',
            'POST /admin/carousel/list',
            'POST /admin/carousel/meta',
            'POST /admin/carousel/reorder',
        ])
    })

    it('公开读取返回白名单轮播项', async () => {
        const rpc = makeRpc()
        const spy = vi.spyOn(rpc, 'carouselPublicList')
        const route = createCarouselRoutes(rpc)[0]
        const result = await route.handler(makeContext('{}'))
        expect(spy).toHaveBeenCalledWith(1)
        expect(result.status).toBe(200)
        expect(result.payload).toMatchObject({ result: { items: [{ badge: '客户故事' }] } })
    })

    it('拒绝 javascript: 跳转链接', async () => {
        const rpc = makeRpc()
        const spy = vi.spyOn(rpc, 'carouselMetaUpsert')
        const route = createCarouselRoutes(rpc)[2]
        const unsafeLink = ['javascript', 'alert(1)'].join(':')
        await expect(route.handler(makeContext(JSON.stringify({ ...VALID_META, linkUrl: unsafeLink }))))
            .rejects.toThrow(ContentRequestError)
        expect(spy).not.toHaveBeenCalled()
    })

    it('接受站内链接并透传展示元数据', async () => {
        const rpc = makeRpc()
        const spy = vi.spyOn(rpc, 'carouselMetaUpsert')
        const route = createCarouselRoutes(rpc)[2]
        const result = await route.handler(makeContext(JSON.stringify(VALID_META)))
        expect(spy).toHaveBeenCalledWith(1, VALID_META)
        expect(result.status).toBe(200)
    })

    it('排序校验失败时返回 400', async () => {
        const rpc = makeRpc({ carouselReorder: async () => false })
        const route = createCarouselRoutes(rpc)[3]
        await expect(route.handler(makeContext(JSON.stringify({ ids: [1, 2] }))))
            .rejects.toMatchObject({ status: 400, code: 'CAROUSEL_INVALID' })
    })
})

describe('轮播 SQL 与种子同步', () => {
    const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

    it('增量迁移与全新建库 schema 完全一致', () => {
        expect(read('packages/database/migrations/0157_carousel_rpc.sql'))
            .toBe(read('packages/database/schema/0085_carousel_rpc.sql'))
    })

    it('四个 RPC 均撤销 PUBLIC 并授予 service_role，同时登记 story 文件模块', () => {
        const sql = read('packages/database/migrations/0157_carousel_rpc.sql')
        for (const fn of ['_carousel_rows', 'carousel_public_list', 'carousel_admin_list', 'carousel_meta_upsert', 'carousel_reorder']) {
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${fn}`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${fn}`)
        }
        expect(sql).toContain("'story', '客户故事配图'")
    })

    it('客户故事分类 slug 与后台菜单入口保持同步', () => {
        expect(STORY_CATEGORY_SLUG).toBe('story')
        const categorySeed = read('packages/database/seeds/0013_customer_story_category_seed.sql')
        expect(categorySeed).toContain("'客户故事', 'story'")
        expect(categorySeed).toContain("'category'")
        const menuSeed = read('packages/database/seeds/0013_login_carousel_menu_seed.sql')
        expect(menuSeed).toContain("'/content/login-carousel', '登录轮播'")
        expect(menuSeed).toContain("'/content/login-carousel', 'permission', 'content:read'")
        expect(read('apps/src/register/router.ts')).toContain("path: '/content/login-carousel'")
    })
})
