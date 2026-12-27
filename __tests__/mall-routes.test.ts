/**
 * 商城公开路由与场景短码解析测试：校验 product 商城公开接口装配、参数透传与空态透传，以及 scene 短码解析处理器。
 * 复用约定：内存 RPC 桩直接调用路由处理器，不连接数据库；公开端点仅两段守卫，请求不携带租户。
 * 关键约束：请求体 tenantId 被剥离；无效场景码统一 404 SCENE_INVALID，不泄露存在性。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ProductRpc } from '../cloudfunctions/product/lib/rpc'
import type { SceneRpc } from '../cloudfunctions/scene/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { MallPublicEndpoint, type MallCategoryResult, type MallHomeResult } from '../cloudfunctions/product/mall.contracts'
import { createProductScope, type ProductScope } from '../cloudfunctions/product/middleware/context'
import { buildRoutes as buildProductRoutes } from '../cloudfunctions/product/routes'
import { PRODUCT_PATHS } from '../cloudfunctions/product/routes/shared'
import { createSceneScope, type SceneScope } from '../cloudfunctions/scene/middleware/context'
import { buildRoutes as buildSceneRoutes } from '../cloudfunctions/scene/routes'
import { SCENE_PATHS } from '../cloudfunctions/scene/routes/shared'
import { ScenePublicEndpoint } from '../cloudfunctions/scene/scene.contracts'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeRequest(path: string, rawBody: string): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: path,
        path,
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function makeProductCtx(path: string, rawBody: string): RouteContext<ProductScope> {
    const scope = createProductScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    return { request: makeRequest(path, rawBody), scope, params: {} }
}

function makeSceneCtx(path: string, rawBody: string): RouteContext<SceneScope> {
    const scope = createSceneScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    return { request: makeRequest(path, rawBody), scope, params: {} }
}

const EMPTY_HOME: MallHomeResult = { categories: [], items: [], empty: true, emptyReason: 'NO_MALL_PRODUCTS' }

describe('商城公开路由装配与处理器', () => {
    it('product 装配 3 条商城公开端点且仅两段公开守卫，契约前缀一致', () => {
        const routes = buildProductRoutes({} as ProductRpc)
        expect(routes).toHaveLength(49)
        const mallRoutes = routes.filter((route) => route.path.startsWith('/public/mall/'))
        expect(mallRoutes.map((route) => route.path)).toEqual([
            PRODUCT_PATHS.publicMallHome,
            PRODUCT_PATHS.publicMallCategory,
            PRODUCT_PATHS.publicMallDetail,
        ])
        for (const route of mallRoutes) {
            expect(route.method).toBe('POST')
            expect(route.guards).toHaveLength(2)
        }
        expect(MallPublicEndpoint.HOME).toBe(`/product${PRODUCT_PATHS.publicMallHome}`)
        expect(MallPublicEndpoint.CATEGORY).toBe(`/product${PRODUCT_PATHS.publicMallCategory}`)
        expect(MallPublicEndpoint.DETAIL).toBe(`/product${PRODUCT_PATHS.publicMallDetail}`)
        const rpcSource = read('cloudfunctions/product/lib/rpc.ts')
        expect(rpcSource).toContain("'mall_home'")
        expect(rpcSource).toContain("'mall_category'")
        expect(rpcSource).toContain("'mall_detail'")
    })

    it('首页与分类检索剥离租户字段并透传白名单参数，空态结果原样返回', async () => {
        const captured: unknown[] = []
        const rpc = {} as ProductRpc
        rpc.mallHome = async (tenantId, query) => {
            captured.push({ kind: 'home', tenantId, query })
            return EMPTY_HOME
        }
        const categoryResult: MallCategoryResult = {
            items: [],
            total: 0,
            page: 2,
            pageSize: 20,
            empty: true,
            emptyReason: 'NO_MATCHED_PRODUCTS',
        }
        rpc.mallCategory = async (tenantId, query) => {
            captured.push({ kind: 'category', tenantId, query })
            return categoryResult
        }
        const routes = buildProductRoutes(rpc)
        const homeRoute = routes.find((route) => route.path === PRODUCT_PATHS.publicMallHome)
        const categoryRoute = routes.find((route) => route.path === PRODUCT_PATHS.publicMallCategory)
        if (homeRoute === undefined || categoryRoute === undefined) throw new Error('缺少商城公开路由')

        const home = await homeRoute.handler(
            makeProductCtx(PRODUCT_PATHS.publicMallHome, JSON.stringify({ channel: 'GENERAL', keyword: ' 蛋糕 ', limit: 10, tenantId: 9 })),
        )
        expect(home.status).toBe(200)
        expect(home.payload.result).toEqual(EMPTY_HOME)
        expect(captured[0]).toEqual({
            kind: 'home',
            tenantId: 1,
            query: { channel: 'GENERAL', keyword: '蛋糕', limit: 10 },
        })
        await expect(
            homeRoute.handler(makeProductCtx(PRODUCT_PATHS.publicMallHome, JSON.stringify({ channel: 'BAD' }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })

        const category = await categoryRoute.handler(
            makeProductCtx(PRODUCT_PATHS.publicMallCategory, JSON.stringify({ categoryId: 3, page: 2, tenantId: 9 })),
        )
        expect(category.status).toBe(200)
        expect(category.payload.result).toEqual(categoryResult)
        expect(captured[1]).toEqual({
            kind: 'category',
            tenantId: 1,
            query: { categoryId: 3, page: 2, pageSize: 20 },
        })
        const categoryDefault = await categoryRoute.handler(
            makeProductCtx(PRODUCT_PATHS.publicMallCategory, '{}'),
        )
        expect(categoryDefault.status).toBe(200)
        expect(captured[2]).toEqual({
            kind: 'category',
            tenantId: 1,
            query: { page: 1, pageSize: 20 },
        })
        await expect(
            categoryRoute.handler(makeProductCtx(PRODUCT_PATHS.publicMallCategory, JSON.stringify({ pageSize: 101 }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })

    it('商品详情按 spuId 透传租户并原样返回不可见空态，非法 spuId 归一 400', async () => {
        const captured: unknown[] = []
        const rpc = {} as ProductRpc
        rpc.mallDetail = async (tenantId, spuId) => {
            captured.push({ tenantId, spuId })
            if (spuId === 7) {
                return { item: null, empty: true, emptyReason: 'PRODUCT_NOT_AVAILABLE' }
            }
            return { item: null, empty: true, emptyReason: 'PRODUCT_NOT_AVAILABLE' }
        }
        const route = buildProductRoutes(rpc).find((item) => item.path === PRODUCT_PATHS.publicMallDetail)
        if (route === undefined) throw new Error('缺少商城详情路由')
        const result = await route.handler(
            makeProductCtx(PRODUCT_PATHS.publicMallDetail, JSON.stringify({ spuId: 7, tenantId: 9 })),
        )
        expect(result.status).toBe(200)
        expect(result.payload.result).toEqual({ item: null, empty: true, emptyReason: 'PRODUCT_NOT_AVAILABLE' })
        expect(captured).toEqual([{ tenantId: 1, spuId: 7 }])
        await expect(
            route.handler(makeProductCtx(PRODUCT_PATHS.publicMallDetail, JSON.stringify({ spuId: 0 }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(
            route.handler(makeProductCtx(PRODUCT_PATHS.publicMallDetail, JSON.stringify({ spuId: '7' }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })
})

describe('场景短码解析端点', () => {
    it('公开端点装配在场景函数中且使用公开守卫', () => {
        const routes = buildSceneRoutes({} as SceneRpc)
        expect(routes).toHaveLength(7)
        expect(routes.find((item) => item.path === SCENE_PATHS.publicPrefetch)?.guards).toHaveLength(2)
        const route = routes.find((item) => item.path === SCENE_PATHS.publicCodeResolve)
        expect(route?.guards).toHaveLength(2)
        expect(ScenePublicEndpoint.CODE_RESOLVE).toBe(`/scene${SCENE_PATHS.publicCodeResolve}`)
        const rpcSource = read('cloudfunctions/scene/lib/rpc.ts')
        expect(rpcSource).toContain("'scene_code_resolve'")
        expect(rpcSource).toContain('p_code')
        const routePath = read('cloudfunctions/scene/lib/route-path.ts')
        expect(routePath).toContain("'/public'")
    })

    it('有效短码返回解析结果，无效短码统一 404 SCENE_INVALID，非法格式归一 400', async () => {
        const resolved = {
            code: 'MALLSMOKE',
            codeType: 'MALL',
            tenantId: 1,
            storeId: null,
            bizId: 42,
        }
        const calls: string[] = []
        const rpc = {} as SceneRpc
        rpc.publicCodeResolve = async (code) => {
            calls.push(code)
            return code === 'MALLSMOKE' ? resolved : null
        }
        const route = buildSceneRoutes(rpc).find((item) => item.path === SCENE_PATHS.publicCodeResolve)
        if (route === undefined) throw new Error('缺少场景码解析路由')
        const ok = await route.handler(
            makeSceneCtx(SCENE_PATHS.publicCodeResolve, JSON.stringify({ code: 'MALLSMOKE', tenantId: 9 })),
        )
        expect(ok.status).toBe(200)
        expect(ok.payload.result).toEqual({ item: resolved })
        expect(calls).toEqual(['MALLSMOKE'])
        await expect(
            route.handler(makeSceneCtx(SCENE_PATHS.publicCodeResolve, JSON.stringify({ code: 'UNKNOWN1' }))),
        ).rejects.toMatchObject({ status: 404, code: 'SCENE_INVALID' })
        await expect(
            route.handler(makeSceneCtx(SCENE_PATHS.publicCodeResolve, JSON.stringify({ code: 'ab' }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })
})
