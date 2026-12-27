/**
 * 拆分后业务模块测试：覆盖 scene / agent / order 三个云函数的字段校验、路由装配与典型处理器行为。
 * 复用约定：以内存 RPC 桩与最小请求上下文直接调用处理器，不连数据库、不启 HTTP。
 * 关键约束：各模块路由权限守卫独立装配；订单不存在返回 404，业务参数非法返回 400。
 */
import { describe, expect, it } from 'vitest'
import type { AgentRpc } from '../cloudfunctions/agent/lib/rpc'
import type { OrderRpc } from '../cloudfunctions/order/lib/rpc'
import type { SceneRpc } from '../cloudfunctions/scene/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { AgentPermission } from '../cloudfunctions/agent/agent.contracts'
import { AgentRequestError } from '../cloudfunctions/agent/lib/response'
import { createAgentScope, type AgentScope } from '../cloudfunctions/agent/middleware/context'
import { buildRoutes as buildAgentRoutes } from '../cloudfunctions/agent/routes'
import { agentScopeUpsertSchema, parseBody as parseAgentBody } from '../cloudfunctions/agent/routes/fields'
import { AGENT_PATHS } from '../cloudfunctions/agent/routes/shared'
import { OrderRequestError } from '../cloudfunctions/order/lib/response'
import { createOrderScope, type OrderScope } from '../cloudfunctions/order/middleware/context'
import { OrderPermission } from '../cloudfunctions/order/order.contracts'
import { buildRoutes as buildOrderRoutes } from '../cloudfunctions/order/routes'
import {
    orderCreateSchema,
    orderTransitionSchema,
    parseBody as parseOrderBody,
} from '../cloudfunctions/order/routes/fields'
import { ORDER_PATHS } from '../cloudfunctions/order/routes/shared'
import { SceneRequestError } from '../cloudfunctions/scene/lib/response'
import { createSceneScope, type SceneScope } from '../cloudfunctions/scene/middleware/context'
import { buildRoutes as buildSceneRoutes } from '../cloudfunctions/scene/routes'
import { parseBody as parseSceneBody, sceneProductUpsertSchema } from '../cloudfunctions/scene/routes/fields'
import { SCENE_PATHS } from '../cloudfunctions/scene/routes/shared'
import { ScenePermission } from '../cloudfunctions/scene/scene.contracts'

const NOW = 1_800_000_000_000

function makeRequest(rawBody: string): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/',
        path: '/',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function makeCtx<TScope extends AgentScope | OrderScope | SceneScope>(
    createScope: (seed: { requestId: string; startedAt: number }) => TScope,
    rawBody: string,
): RouteContext<TScope> {
    const scope = createScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return { request: makeRequest(rawBody), scope, params: {} }
}

describe('业务模块权限码与路由装配', () => {
    it('scene / agent / order 权限码与菜单分组独立', () => {
        expect(ScenePermission.READ).toBe('scene:read')
        expect(ScenePermission.UPDATE).toBe('scene:update')
        expect(AgentPermission.READ).toBe('agent:read')
        expect(AgentPermission.UPDATE).toBe('agent:update')
        expect(OrderPermission.READ).toBe('order:read')
        expect(OrderPermission.UPDATE).toBe('order:update')
    })

    it('三个模块端点数量与守卫装配符合划分', () => {
        const sceneRoutes = buildSceneRoutes({} as SceneRpc)
        const agentRoutes = buildAgentRoutes({} as AgentRpc)
        const orderRoutes = buildOrderRoutes({} as OrderRpc)
        expect(sceneRoutes.map((route) => route.path)).toEqual([
            SCENE_PATHS.publicProductsList,
            SCENE_PATHS.publicProductResolve,
            SCENE_PATHS.publicCodeResolve,
            SCENE_PATHS.publicPrefetch,
            SCENE_PATHS.productsList,
            SCENE_PATHS.productsUpsert,
            SCENE_PATHS.productsDelete,
        ])
        expect(agentRoutes.map((route) => route.path)).toEqual([
            AGENT_PATHS.publicScopes,
            AGENT_PATHS.scopesList,
            AGENT_PATHS.scopesUpsert,
            AGENT_PATHS.scopesDelete,
        ])
        expect(orderRoutes.map((route) => route.path)).toEqual([
            ORDER_PATHS.publicStatus,
            ORDER_PATHS.publicMallCheckout,
            ORDER_PATHS.publicMallOrderCreate,
            ORDER_PATHS.ordersList,
            ORDER_PATHS.ordersGet,
            ORDER_PATHS.ordersCreate,
            ORDER_PATHS.ordersTransition,
            ORDER_PATHS.ordersShip,
            ORDER_PATHS.ordersExport,
            ORDER_PATHS.afterSaleList,
            ORDER_PATHS.afterSaleSubmit,
            ORDER_PATHS.afterSaleAudit,
            ORDER_PATHS.posPolicyList,
            ORDER_PATHS.posPolicyUpsert,
            ORDER_PATHS.posCheckoutPreview,
            ORDER_PATHS.posAuthorizationRequest,
            ORDER_PATHS.posAuthorizationDecide,
            ORDER_PATHS.tablesList,
            ORDER_PATHS.tablesUpsert,
            ORDER_PATHS.tablesOpen,
            ORDER_PATHS.tablesAddItems,
            ORDER_PATHS.tablesMerge,
            ORDER_PATHS.tablesClear,
            ORDER_PATHS.tablesReservation,
        ])
        ;[...sceneRoutes, ...agentRoutes, ...orderRoutes].forEach((route) => {
            expect(route.method).toBe('POST')
            expect(route.guards?.length).toBe(route.path.startsWith('/public/') ? 2 : 5)
        })
    })
})

describe('业务模块字段校验', () => {
    it('场景商品拒绝负价格', () => {
        expect(
            parseSceneBody(sceneProductUpsertSchema, {
                rawBody: '{"sceneId":1,"spuId":2,"priceCents":990}',
            }),
        ).toMatchObject({ sceneId: 1, spuId: 2 })
        expect(() =>
            parseSceneBody(sceneProductUpsertSchema, {
                rawBody: '{"sceneId":1,"spuId":2,"priceCents":-1}',
            }),
        ).toThrow(SceneRequestError)
    })

    it('代理商范围拒绝非法类型与佣金比例', () => {
        expect(
            parseAgentBody(agentScopeUpsertSchema, {
                rawBody: '{"agentId":1,"type":1,"refId":2,"commissionRate":0.1}',
            }),
        ).toMatchObject({ agentId: 1, type: 1 })
        expect(() =>
            parseAgentBody(agentScopeUpsertSchema, {
                rawBody: '{"agentId":1,"type":4,"refId":2}',
            }),
        ).toThrow(AgentRequestError)
        expect(() =>
            parseAgentBody(agentScopeUpsertSchema, {
                rawBody: '{"agentId":1,"type":1,"refId":2,"commissionRate":1.5}',
            }),
        ).toThrow(AgentRequestError)
    })

    it('订单创建与状态流转校验必填字段与状态枚举', () => {
        const valid = JSON.stringify({
            orderNo: 'O202612250001',
            items: [{ spuId: 1, skuId: 11, quantity: 2 }],
            receiverName: '张三',
            receiverPhone: '13800138000',
            receiverAddr: '测试地址',
        })
        expect(parseOrderBody(orderCreateSchema, { rawBody: valid })).toMatchObject({ orderNo: 'O202612250001' })
        expect(() =>
            parseOrderBody(orderCreateSchema, { rawBody: valid.replace('"quantity":2', '"quantity":0') }),
        ).toThrow(OrderRequestError)
        expect(parseOrderBody(orderTransitionSchema, { rawBody: '{"id":1,"status":6}' })).toMatchObject({ status: 6 })
        expect(() => parseOrderBody(orderTransitionSchema, { rawBody: '{"id":1,"status":9}' })).toThrow(
            OrderRequestError,
        )
    })
})

describe('订单处理器行为', () => {
    it('订单详情不存在返回 404 业务错误', async () => {
        const rpc = { orderGet: async () => null } as OrderRpc
        const route = buildOrderRoutes(rpc).find((item) => item.path === ORDER_PATHS.ordersGet)
        if (route === undefined) throw new Error('缺少订单详情路由')
        await expect(route.handler(makeCtx(createOrderScope, '{"id":9}'))).rejects.toMatchObject({
            status: 404,
            code: 'NOT_FOUND',
        })
    })

    it('订单创建与状态流转透传租户与参数', async () => {
        const calls: string[] = []
        const rpc = {
            orderCreate: async (tenantId: number, payload: { orderNo: string }) => {
                calls.push(`create:${tenantId}:${payload.orderNo}`)
                return { id: 1, orderNo: payload.orderNo, totalAmount: '9.90', isIdempotent: false }
            },
            orderTransition: async (tenantId: number, id: number, status: number) => {
                calls.push(`transition:${tenantId}:${id}:${status}`)
                return { id, status }
            },
        } as OrderRpc
        const routes = buildOrderRoutes(rpc)
        const create = routes.find((item) => item.path === ORDER_PATHS.ordersCreate)
        const transition = routes.find((item) => item.path === ORDER_PATHS.ordersTransition)
        if (create === undefined || transition === undefined) throw new Error('缺少订单路由')
        const body = JSON.stringify({
            orderNo: 'O202612250002',
            items: [{ spuId: 1, skuId: 11, quantity: 1 }],
            receiverName: '张三',
            receiverPhone: '13800138000',
            receiverAddr: '测试地址',
        })
        const created = await create.handler(makeCtx(createOrderScope, body))
        expect(created.status).toBe(200)
        const changed = await transition.handler(makeCtx(createOrderScope, '{"id":1,"status":2}'))
        expect(changed.status).toBe(200)
        expect(calls).toEqual(['create:1:O202612250002', 'transition:1:1:2'])
    })
})

describe('场景与代理商处理器行为', () => {
    it('场景商品列表透传租户与场景筛选', async () => {
        const calls: Array<Record<string, unknown>> = []
        const rpc = {
            sceneProductList: async (tenantId: number, sceneId: number | null) => {
                calls.push({ tenantId, sceneId })
                return []
            },
        } as SceneRpc
        const route = buildSceneRoutes(rpc).find((item) => item.path === SCENE_PATHS.productsList)
        if (route === undefined) throw new Error('缺少场景商品列表路由')
        const result = await route.handler(makeCtx(createSceneScope, '{"sceneId":5}'))
        expect(result.status).toBe(200)
        expect(calls).toEqual([{ tenantId: 1, sceneId: 5 }])
    })

    it('代理商商品范围列表透传租户与代理商筛选', async () => {
        const calls: Array<Record<string, unknown>> = []
        const rpc = {
            agentScopeList: async (tenantId: number, agentId: number | null) => {
                calls.push({ tenantId, agentId })
                return []
            },
        } as AgentRpc
        const route = buildAgentRoutes(rpc).find((item) => item.path === AGENT_PATHS.scopesList)
        if (route === undefined) throw new Error('缺少代理商商品范围列表路由')
        const result = await route.handler(makeCtx(createAgentScope, '{"agentId":3}'))
        expect(result.status).toBe(200)
        expect(calls).toEqual([{ tenantId: 1, agentId: 3 }])
    })
})
