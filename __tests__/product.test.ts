/**
 * 商品域单元测试：覆盖规格组合工具、入参校验、路由装配与典型处理器响应/错误行为。
 * 复用约定：纯函数直接调用，处理器以内存 RPC 桩与最小请求上下文驱动，不连数据库、不启 HTTP。
 * 关键约束：路由数量与权限守卫装配必须完整；业务错误须保留 400/404 状态码而非落 500。
 */
import { describe, expect, it } from 'vitest'
import type { ProductRpc } from '../cloudfunctions/product/lib/rpc'
import type { SessionAuthStore } from '../cloudfunctions/product/lib/session-auth'
import type { ProductScope } from '../cloudfunctions/product/middleware/context'
import type { ProductCategoryItem } from '../packages/contracts'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { ProductRequestError } from '../cloudfunctions/product/lib/response'
import { createProductScope } from '../cloudfunctions/product/middleware/context'
import { buildRoutes } from '../cloudfunctions/product/routes'
import {
    parseBody,
    aftersaleTemplateUpsertSchema,
    productListSchema,
    productUpsertSchema,
    skuTemplateUpsertSchema,
    stockLookupSchema,
} from '../cloudfunctions/product/routes/fields'
import { PRODUCT_PATHS as EXT_PATHS, PRODUCT_PATHS } from '../cloudfunctions/product/routes/shared'
import {
    buildCategoryTree,
    flattenCategoryRows,
    generateSkuDrafts,
    normalizeSpecValue,
    parseSpecValues,
} from '../modules/product/utils'

const NOW = 1_800_000_000_000

function createRpc(): ProductRpc {
    return {} as ProductRpc
}

function createStore(): SessionAuthStore {
    return {
        getSession: async () => null,
        readPermissions: async () => [],
    }
}

function makeRequest(rawBody: string): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/products/list',
        path: '/products/list',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function makeCtx(rawBody: string): RouteContext<ProductScope> {
    const scope = createProductScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 'default'
    scope.uid = 'uid-1'
    return { request: makeRequest(rawBody), scope, params: {} }
}

function category(overrides: Partial<ProductCategoryItem> & { id: number; name: string }): ProductCategoryItem {
    return {
        parentId: null,
        image: null,
        sort: 0,
        status: 1,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        ...overrides,
    }
}

describe('分类树工具', () => {
    it('按 sort 与 id 排序并挂接子节点，缺失父节点归为根', () => {
        const tree = buildCategoryTree([
            category({ id: 2, name: '女装', parentId: 1, sort: 1 }),
            category({ id: 1, name: '服装', sort: 2 }),
            category({ id: 3, name: '男装', parentId: 1, sort: 0 }),
            category({ id: 4, name: '孤儿分类', parentId: 99 }),
        ])
        expect(tree.map((node) => node.id)).toEqual([4, 1])
        expect(tree[1].children.map((node) => node.id)).toEqual([3, 2])
    })

    it('展平后保留层级深度', () => {
        const rows = flattenCategoryRows(
            buildCategoryTree([category({ id: 1, name: '服装' }), category({ id: 2, name: '女装', parentId: 1 })]),
        )
        expect(rows.map((row) => [row.item.id, row.depth])).toEqual([
            [1, 0],
            [2, 1],
        ])
    })
})

describe('规格组合工具', () => {
    it('规范化 JSON 文本后按 specValue 复用已有 SKU 价格与 ID', () => {
        expect(normalizeSpecValue('{"颜色": "红"}')).toBe('{"颜色":"红"}')
        const drafts = generateSkuDrafts(
            [
                { name: '颜色', values: ['红', '蓝'] },
                { name: '尺码', values: ['S'] },
            ],
            [
                {
                    id: 11,
                    specName: '颜色;尺码',
                    specValue: '{"颜色": "红", "尺码": "S"}',
                    price: 99,
                    stock: 5,
                    code: 'SKU-1',
                    image: '',
                },
            ],
        )
        expect(drafts).toHaveLength(2)
        expect(drafts[0]).toMatchObject({
            id: 11,
            price: 99,
            stock: 5,
            code: 'SKU-1',
            specValue: '{"颜色":"红","尺码":"S"}',
        })
        expect(drafts[1]).toMatchObject({ price: 0, stock: 0, specValue: '{"颜色":"蓝","尺码":"S"}' })
    })

    it('规格值去重并忽略空项', () => {
        expect(parseSpecValues('红, 蓝，红,')).toEqual(['红', '蓝'])
    })
})

describe('商品接口字段校验', () => {
    it('列表入参补默认分页并校验状态枚举', () => {
        expect(parseBody(productListSchema, { rawBody: '{"page":2,"pageSize":10}' })).toMatchObject({
            page: 2,
            pageSize: 10,
        })
        expect(() => parseBody(productListSchema, { rawBody: '{"status":2}' })).toThrow(ProductRequestError)
    })

    it('保存入参校验图片协议、规格 JSON 与 SKU 编码字符集', () => {
        const valid = JSON.stringify({
            title: '测试商品',
            suggestPrice: 10,
            cover: '',
            images: ['https://example.com/a.png'],
            skus: [{ specName: '颜色', specValue: '{"颜色":"红"}', price: 9.9, stock: 2, code: 'SKU_1' }],
        })
        expect(parseBody(productUpsertSchema, { rawBody: valid })).toMatchObject({ title: '测试商品' })

        expect(() =>
            parseBody(productUpsertSchema, {
                rawBody: JSON.stringify({ title: 'A', cover: 'ftp://example.com/a.png' }),
            }),
        ).toThrow(ProductRequestError)
        expect(() =>
            parseBody(productUpsertSchema, {
                rawBody: JSON.stringify({
                    title: 'A',
                    skus: [{ specName: '颜色', specValue: '红', price: 1, stock: 1 }],
                }),
            }),
        ).toThrow(ProductRequestError)
        expect(() =>
            parseBody(productUpsertSchema, {
                rawBody: JSON.stringify({
                    title: 'A',
                    skus: [{ specName: '颜色', specValue: '{}', price: 1, stock: 1, code: 'BAD CODE' }],
                }),
            }),
        ).toThrow(ProductRequestError)
        expect(() =>
            parseBody(productUpsertSchema, { rawBody: JSON.stringify({ title: 'A', suggestPrice: -1 }) }),
        ).toThrow(ProductRequestError)
    })

    it('库存查询至少提供 skuId 或 code', () => {
        expect(parseBody(stockLookupSchema, { rawBody: '{"code":"SKU-1"}' })).toMatchObject({ code: 'SKU-1' })
        expect(() => parseBody(stockLookupSchema, { rawBody: '{}' })).toThrow(ProductRequestError)
    })
})

describe('商品路由装配与处理器', () => {
    it('装配 39 条管理端点与 5 条公开端点且守卫独立', () => {
        const routes = buildRoutes(createRpc(), createStore())
        expect(routes).toHaveLength(44)
        routes.forEach((route) => {
            expect(route.method).toBe('POST')
            expect(route.guards?.length).toBe(route.path.startsWith('/public/') ? 2 : 5)
        })
        expect(routes.map((route) => route.path)).toContain(PRODUCT_PATHS.productsUpsert)
        expect(routes.map((route) => route.path)).toContain(PRODUCT_PATHS.stockRollback)
    })

    it('商品列表处理器透传租户与分页参数并返回业务数据', async () => {
        const rpc = createRpc()
        const captured: Array<Record<string, unknown>> = []
        rpc.productList = async (tenantId, query) => {
            captured.push({ tenantId, query })
            return {
                items: [
                    {
                        id: 1,
                        title: '测试商品',
                        code: null,
                        categoryId: null,
                        categoryName: null,
                        brandId: null,
                        brandName: null,
                        summary: null,
                        suggestPrice: '1.00',
                        hasSku: false,
                        cover: null,
                        images: [],
                        status: 1,
                        sort: 0,
                        stock: 0,
                        skuCount: 1,
                        createdAt: '2026-01-01T00:00:00Z',
                        updatedAt: '2026-01-01T00:00:00Z',
                    },
                ],
                total: 1,
                page: 1,
                pageSize: 20,
            }
        }
        const routes = buildRoutes(rpc, createStore())
        const route = routes.find((item) => item.path === PRODUCT_PATHS.productsList)
        if (route === undefined) throw new Error('缺少列表路由')
        const result = await route.handler(makeCtx('{"page":1,"pageSize":20}'))
        expect(result.status).toBe(200)
        expect(captured[0]).toMatchObject({ tenantId: 'default', query: { page: 1, pageSize: 20 } })
        expect(result.payload.result).toMatchObject({ total: 1, page: 1, pageSize: 20 })
    })

    it('详情不存在返回 404 业务错误，非法入参返回 400 业务错误', async () => {
        const rpc = createRpc()
        rpc.productGet = async () => null
        const routes = buildRoutes(rpc, createStore())
        const getRoute = routes.find((item) => item.path === PRODUCT_PATHS.productsGet)
        if (getRoute === undefined) throw new Error('缺少详情路由')
        await expect(getRoute.handler(makeCtx('{"id":9}'))).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })

        const upsertRoute = routes.find((item) => item.path === PRODUCT_PATHS.productsUpsert)
        if (upsertRoute === undefined) throw new Error('缺少保存路由')
        await expect(upsertRoute.handler(makeCtx('{"title":""}'))).rejects.toMatchObject({ status: 400 })
    })
})

describe('商品扩展能力校验与路由', () => {
    it('SKU 模板与售后模板校验规格组与正文非空', () => {
        expect(
            parseBody(skuTemplateUpsertSchema, {
                rawBody: JSON.stringify({ name: '服装规格', specs: [{ name: '颜色', values: ['红', '蓝'] }] }),
            }),
        ).toMatchObject({ name: '服装规格' })
        expect(() =>
            parseBody(skuTemplateUpsertSchema, {
                rawBody: JSON.stringify({ name: '空规格', specs: [{ name: '颜色', values: ['红', '红'] }] }),
            }),
        ).toThrow(ProductRequestError)
        expect(
            parseBody(aftersaleTemplateUpsertSchema, {
                rawBody: JSON.stringify({ title: '七天无理由', content: '## 售后说明' }),
            }),
        ).toMatchObject({ title: '七天无理由' })
        expect(() => parseBody(aftersaleTemplateUpsertSchema, { rawBody: '{"title":"A","content":""}' })).toThrow(
            ProductRequestError,
        )
    })

    it('商品保存调用单事务 RPC，一次完成 SPU/SKU/属性写入', async () => {
        const rpc = createRpc()
        const calls: string[] = []
        rpc.saveFull = async (tenantId, _operator, payload, skus, attributes) => {
            calls.push(tenantId)
            expect(payload).toMatchObject({ title: '单事务商品', aftersaleTemplateId: 3 })
            expect(skus).toHaveLength(1)
            expect(attributes).toHaveLength(1)
            return { id: 7 }
        }
        const routes = buildRoutes(rpc, createStore())
        const route = routes.find((item) => item.path === PRODUCT_PATHS.productsUpsert)
        if (route === undefined) throw new Error('缺少保存路由')
        const result = await route.handler(
            makeCtx(
                JSON.stringify({
                    title: '单事务商品',
                    aftersaleTemplateId: 3,
                    skus: [{ specName: '颜色', specValue: '{"颜色":"红"}', price: 1, stock: 2 }],
                    attributes: [{ attributeId: 1, value: '红' }],
                }),
            ),
        )
        expect(result.status).toBe(200)
        expect(calls).toEqual(['default'])
        expect(result.payload.result).toEqual({ id: 7 })
    })

    it('价格日志支持不传商品 ID 查全量，扩展端点全部装配并受守卫保护', async () => {
        const rpc = createRpc()
        let receivedSpuId: number | null = 99
        rpc.priceLogs = async (_tenantId, spuId) => {
            receivedSpuId = spuId
            return { items: [], total: 0 }
        }
        const routes = buildRoutes(rpc, createStore())
        const priceRoute = routes.find((item) => item.path === PRODUCT_PATHS.productsPriceLogs)
        if (priceRoute === undefined) throw new Error('缺少价格日志路由')
        const result = await priceRoute.handler(makeCtx('{}'))
        expect(result.status).toBe(200)
        expect(receivedSpuId).toBeNull()

        const extensionPaths = [
            EXT_PATHS.skuTemplatesList,
            EXT_PATHS.skuTemplatesUpsert,
            EXT_PATHS.skuTemplatesDelete,
            EXT_PATHS.aftersaleTemplatesList,
            EXT_PATHS.aftersaleTemplatesUpsert,
            EXT_PATHS.aftersaleTemplatesDelete,
        ]
        extensionPaths.forEach((path) => {
            const route = routes.find((item) => item.path === path)
            expect(route).toBeDefined()
            expect(route?.method).toBe('POST')
            expect(route?.guards?.length).toBe(5)
        })
    })
})
