/**
 * 登录轮播测试：覆盖 story 分类公开读取、路由装配与 SQL/种子同步契约。
 * 复用约定：注入内存 ContentRpc 直接调用路由 handler，不连接数据库与云函数网关。
 * 关键约束：轮播仅返回已发布公开 post 白名单字段；全新建库 schema 必须包含同一套 RPC 定义与授权。
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { STORY_CATEGORY_SLUG, type CarouselPostItem } from '@packages/contracts'
import type { ContentRpc } from '../cloudfunctions/content/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { createContentScope, type ContentScope } from '../cloudfunctions/content/middleware/context'
import { createCarouselRoutes } from '../cloudfunctions/content/routes/carousel'

const NOW = 1_800_000_000_000

const STORY: CarouselPostItem = {
    id: 1,
    publicId: '00000000-0000-4000-8000-000000000001',
    slug: 'workbuddy-story',
    title: '不写一行后端代码，WorkBuddy 把想法直接变成可访问的应用',
    excerpt: '借助 CloudBase 自动开启独立环境',
    thumbnail: '',
    publishedAt: '2026-01-01T00:00:00Z',
}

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
        postTypeList: async () => [],
        carouselPublicList: async () => [STORY],
        ...overrides,
    }
}

describe('登录轮播路由', () => {
    it('仅装配 1 条公开读取端点', () => {
        const routes = createCarouselRoutes(makeRpc())
        expect(routes.map((route) => `${route.method} ${route.path}`)).toEqual(['POST /public/carousel'])
    })

    it('公开读取返回 story 分类已发布文章白名单', async () => {
        const rpc = makeRpc()
        const spy = vi.spyOn(rpc, 'carouselPublicList')
        const result = await createCarouselRoutes(rpc)[0].handler(makeContext('{}'))
        expect(spy).toHaveBeenCalledWith(1)
        expect(result.status).toBe(200)
        expect(result.payload).toMatchObject({ result: { items: [STORY] } })
    })
})

describe('轮播 SQL 与种子同步', () => {
    const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
    const SCHEMA = 'packages/database/schema/0012_carousel.sql'

    it('全新建库 schema 定义公开列表 RPC 与授权', () => {
        const sql = read(SCHEMA)
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.carousel_public_list(')
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.carousel_public_list')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.carousel_public_list')
    })

    it('仅保留公开列表 RPC，撤销 PUBLIC 并清理废弃元数据 RPC', () => {
        const sql = read(SCHEMA)
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.carousel_public_list')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.carousel_public_list')
        for (const fn of ['_carousel_rows', 'carousel_admin_list', 'carousel_meta_upsert', 'carousel_reorder']) {
            expect(sql).toContain(`DROP FUNCTION IF EXISTS public.${fn}`)
        }
        expect(sql).not.toContain('story_carousel')
    })

    it('story 分类种子保留且登录轮播菜单入口已移除', () => {
        expect(STORY_CATEGORY_SLUG).toBe('story')
        const categorySeed = read('packages/database/seeds/0013_customer_story_category_seed.sql')
        expect(categorySeed).toContain("'客户故事', 'story'")
        expect(categorySeed).toContain("'category'")
        expect(existsSync(resolve(process.cwd(), 'packages/database/seeds/0013_login_carousel_menu_seed.sql'))).toBe(
            false,
        )
        expect(read('apps/src/register/router.ts')).not.toContain('/content/login-carousel')
        expect(read(SCHEMA)).toContain("'/content/login-carousel'")
    })
})
