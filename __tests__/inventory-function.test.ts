/**
 * 库存 RPC 补全与云函数测试：校验 0019 迁移一致、配方/预估/列表分支、12 条路由装配与处理器透传。
 * 复用约定：读取 schema 与迁移做静态断言；处理器以内存 RPC 桩驱动，不连数据库。
 * 关键约束：配方保存仅生成新版本；预估可售不锁库；写处理器操作人取会话 uid，body tenantId 被忽略。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { InventoryRpc } from '../cloudfunctions/inventory/lib/rpc'
import type { InventoryScope } from '../cloudfunctions/inventory/middleware/context'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { InventoryEndpoint } from '../cloudfunctions/inventory/inventory.contracts'
import { InventoryRequestError } from '../cloudfunctions/inventory/lib/response'
import { createInventoryScope } from '../cloudfunctions/inventory/middleware/context'
import { buildRoutes } from '../cloudfunctions/inventory/routes'
import { INVENTORY_PATHS } from '../cloudfunctions/inventory/routes/shared'

const NOW = 1_800_000_000_000
const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

function extractFunction(schema: string, name: string): string {
    const matched = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}[\\s\\S]*?\\n\\$\\$;`).exec(schema)
    if (matched === null) throw new Error(`缺少函数定义：${name}`)
    return matched[0]
}

function makeRequest(rawBody: string): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/stock/list',
        path: '/stock/list',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function makeCtx(rawBody: string): RouteContext<InventoryScope> {
    const scope = createInventoryScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return { request: makeRequest(rawBody), scope, params: {} }
}

const RPC_SIGNATURES = [
    'inventory_stock_list (bigint, jsonb)',
    'inventory_sku_options (bigint, jsonb)',
    'recipe_get (bigint, bigint)',
    'recipe_upsert (bigint, jsonb)',
    'recipe_delete (bigint, bigint)',
    'inventory_stock_estimate (bigint, bigint, bigint)',
]

describe('库存查询、配方与预估 RPC', () => {
    it('0019 schema 与 migration 逐字同步并撤销 PUBLIC 仅授 service_role', () => {
        const schema = read('modules/mall/inventory/database/schema/0019_inventory_query_recipe_rpc.sql')
        expect(schema).toBe(read('modules/mall/inventory/database/migrations/0065_inventory_query_recipe_rpc.sql'))
        for (const signature of RPC_SIGNATURES) {
            expect(schema).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(schema).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
    })

    it('配方按版本保存并校验成品物料，停用置 use_recipe 为假，预估区分配方与自身库存', () => {
        const schema = read('modules/mall/inventory/database/schema/0019_inventory_query_recipe_rpc.sql')
        const upsert = extractFunction(schema, 'recipe_upsert')
        expect(upsert).toContain("item_type = 'PRODUCT'")
        expect(upsert).toContain("item_type = 'MATERIAL'")
        expect(upsert).toContain("'DUPLICATE_MATERIAL'")
        expect(upsert).toContain('FOR UPDATE')
        expect(upsert).toContain('v_version := v_version + 1')
        expect(upsert).toContain('SET use_recipe = TRUE')
        expect(upsert).toContain('SET status = 0')
        const deleted = extractFunction(schema, 'recipe_delete')
        expect(deleted).toContain('SET use_recipe = FALSE')
        const estimate = extractFunction(schema, 'inventory_stock_estimate')
        expect(estimate).toContain("'SELF'")
        expect(estimate).toContain("'RECIPE'")
        expect(estimate).toContain("'RECIPE_MISSING'")
        const list = extractFunction(schema, 'inventory_stock_list')
        expect(list).toContain("p_query->>'lowStock'")
        expect(list).toContain("'isLowStock'")
        expect(extractFunction(schema, 'inventory_sku_options')).toContain('LIMIT 200')
    })
})

function findRoute(rpc: InventoryRpc, path: string) {
    const route = buildRoutes(rpc).find((item) => item.path === path)
    if (route === undefined) throw new Error(`缺少路由：${path}`)
    return route
}

describe('库存云函数路由与处理器', () => {
    it('装配 12 条 POST 端点且与契约端点拼接一致', () => {
        const routes = buildRoutes({} as InventoryRpc)
        expect(routes).toHaveLength(12)
        expect(routes.every((route) => route.method === 'POST' && route.guards?.length === 5)).toBe(true)
        const paths = routes.map((route) => route.path)
        for (const path of Object.values(INVENTORY_PATHS)) expect(paths).toContain(path)
        expect(InventoryEndpoint.STOCK_LIST).toBe(`/inventory${INVENTORY_PATHS.stockList}`)
        expect(InventoryEndpoint.RECIPE_UPSERT).toBe(`/inventory${INVENTORY_PATHS.recipeUpsert}`)
    })

    it('库存列表与入库透传身份租户与操作人，忽略请求体 tenantId', async () => {
        const rpc = {} as InventoryRpc
        let listCaptured: unknown = null
        let inboundCaptured: unknown = null
        rpc.stockList = async (tenantId, query) => {
            listCaptured = { tenantId, query }
            return { items: [], total: 0, page: 1, pageSize: 20 }
        }
        rpc.stockInbound = async (tenantId, input, operator) => {
            inboundCaptured = { tenantId, input, operator }
            return {
                inboundId: 1,
                logId: 2,
                storeId: 1,
                skuId: 5,
                beforeQty: 0,
                stockQty: 5,
                unitCostCents: 300,
                totalCostCents: 1500,
                version: 2,
                resolvedAlerts: 0,
            }
        }
        const listRoute = findRoute(rpc, INVENTORY_PATHS.stockList)
        const inboundRoute = findRoute(rpc, INVENTORY_PATHS.stockInbound)
        const listResult = await listRoute.handler(
            makeCtx(JSON.stringify({ keyword: '奶', page: 1, pageSize: 20, tenantId: 9 })),
        )
        expect(listResult.status).toBe(200)
        expect(listCaptured).toEqual({ tenantId: 1, query: { keyword: '奶', page: 1, pageSize: 20 } })
        const inboundResult = await inboundRoute.handler(
            makeCtx(JSON.stringify({ skuId: 5, quantity: 5, unitCostCents: 300, supplier: 'S', tenantId: 9 })),
        )
        expect(inboundResult.status).toBe(200)
        expect(inboundCaptured).toEqual({
            tenantId: 1,
            input: { skuId: 5, quantity: 5, unitCostCents: 300, supplier: 'S' },
            operator: 'uid-1',
        })
    })

    it('配方读取返回空配方，保存空物料 400，预估配方缺失 422 透出', async () => {
        const rpc = {} as InventoryRpc
        rpc.recipeGet = async () => null
        rpc.stockEstimate = async () => {
            throw new InventoryRequestError(422, 'RECIPE_MISSING', '成品未维护配方')
        }
        const getResult = await findRoute(rpc, INVENTORY_PATHS.recipeGet).handler(
            makeCtx('{"productSkuId":5}'),
        )
        expect(getResult.status).toBe(200)
        expect(getResult.payload.result).toEqual({ item: null })
        await expect(
            findRoute(rpc, INVENTORY_PATHS.recipeUpsert).handler(makeCtx('{"productSkuId":5,"items":[]}')),
        ).rejects.toMatchObject({ status: 400 })
        await expect(
            findRoute(rpc, INVENTORY_PATHS.stockEstimate).handler(makeCtx('{"productSkuId":5}')),
        ).rejects.toMatchObject({ status: 422, code: 'RECIPE_MISSING' })
    })
})
