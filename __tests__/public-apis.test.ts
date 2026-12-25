/**
 * 对外公开 JSON 接口测试：覆盖五个模块的公开只读端点装配、无会话守卫与白名单响应。
 * 复用约定：内存 RPC 桩直接调用路由处理器，不连数据库、不启 HTTP 服务。
 * 关键约束：公开端点仅 2 个守卫（限流 + 租户），不返回收货信息、佣金比例、交易号或密钥。
 */
import { describe, expect, it } from 'vitest'
import type { AgentRpc } from '../cloudfunctions/agent/lib/rpc'
import type { OrderRpc } from '../cloudfunctions/order/lib/rpc'
import type { PaymentRpc } from '../cloudfunctions/payment/lib/rpc'
import type { ProductRpc } from '../cloudfunctions/product/lib/rpc'
import type { SessionAuthStore } from '../cloudfunctions/product/lib/session-auth'
import type { SceneRpc } from '../cloudfunctions/scene/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { createAgentScope, type AgentScope } from '../cloudfunctions/agent/middleware/context'
import { buildRoutes as buildAgentRoutes } from '../cloudfunctions/agent/routes'
import { AGENT_PATHS } from '../cloudfunctions/agent/routes/shared'
import { createOrderScope, type OrderScope } from '../cloudfunctions/order/middleware/context'
import { buildRoutes as buildOrderRoutes } from '../cloudfunctions/order/routes'
import { ORDER_PATHS } from '../cloudfunctions/order/routes/shared'
import { createPaymentScope, type PaymentScope } from '../cloudfunctions/payment/middleware/context'
import { buildRoutes as buildPaymentRoutes } from '../cloudfunctions/payment/routes'
import { PAYMENT_PATHS } from '../cloudfunctions/payment/routes/shared'
import { createProductScope, type ProductScope } from '../cloudfunctions/product/middleware/context'
import { buildRoutes as buildProductRoutes } from '../cloudfunctions/product/routes'
import { PRODUCT_PATHS } from '../cloudfunctions/product/routes/shared'
import { createSceneScope, type SceneScope } from '../cloudfunctions/scene/middleware/context'
import { buildRoutes as buildSceneRoutes } from '../cloudfunctions/scene/routes'
import { SCENE_PATHS } from '../cloudfunctions/scene/routes/shared'
import { AgentEndpoint, AgentPublicEndpoint } from '../modules/agent/agent.contracts'
import { OrderEndpoint, OrderPublicEndpoint } from '../modules/order/order.contracts'
import { PaymentEndpoint, PaymentPublicEndpoint } from '../modules/payment/payment.contracts'
import { ProductEndpoint, ProductPublicEndpoint } from '../modules/product/product.contracts'
import { SceneEndpoint, ScenePublicEndpoint } from '../modules/scene/scene.contracts'

const NOW = 1_800_000_000_000

function makeCtx<TScope extends AgentScope | OrderScope | PaymentScope | ProductScope | SceneScope>(
    createScope: (seed: { requestId: string; startedAt: number }) => TScope,
    rawBody: string,
): RouteContext<TScope> {
    const scope = createScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 'default'
    scope.uid = null
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/public',
        path: '/public',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
    return { request, scope, params: {} }
}

function createStore(): SessionAuthStore {
    return { getSession: async () => null, readPermissions: async () => [] }
}

describe('五模块公开 JSON 端点装配', () => {
    it('公开端点免会话（仅 2 个守卫），管理端点仍为 5 个守卫', () => {
        const cases = [
            {
                routes: buildProductRoutes({} as ProductRpc, createStore()),
                publicPath: PRODUCT_PATHS.publicProductsList,
                adminPath: PRODUCT_PATHS.productsList,
            },
            {
                routes: buildSceneRoutes({} as SceneRpc, createStore()),
                publicPath: SCENE_PATHS.publicProductsList,
                adminPath: SCENE_PATHS.productsList,
            },
            {
                routes: buildAgentRoutes({} as AgentRpc, createStore()),
                publicPath: AGENT_PATHS.publicScopes,
                adminPath: AGENT_PATHS.scopesList,
            },
            {
                routes: buildOrderRoutes({} as OrderRpc, createStore()),
                publicPath: ORDER_PATHS.publicStatus,
                adminPath: ORDER_PATHS.ordersList,
            },
            {
                routes: buildPaymentRoutes({} as PaymentRpc, createStore(), null),
                publicPath: PAYMENT_PATHS.publicStatus,
                adminPath: PAYMENT_PATHS.paymentsList,
            },
        ]
        cases.forEach(({ routes, publicPath, adminPath }) => {
            const pub = routes.find((route) => route.path === publicPath)
            const admin = routes.find((route) => route.path === adminPath)
            expect(pub).toBeDefined()
            expect(pub?.method).toBe('POST')
            expect(pub?.guards?.length).toBe(2)
            expect(admin?.guards?.length).toBe(5)
        })
    })
})

describe('公开端点响应与白名单', () => {
    it('商品公开详情仅返回上架商品与公开字段', async () => {
        const rpc = {
            publicProductGet: async () => ({
                id: 1,
                title: '测试商品',
                code: 'S1',
                categoryId: null,
                categoryName: null,
                brandId: null,
                brandName: null,
                summary: null,
                details: 'Markdown 详情',
                suggestPrice: '9.90',
                hasSku: false,
                cover: null,
                images: [],
                sort: 0,
                stock: 5,
                skuCount: 1,
                createdAt: '2026-12-25T00:00:00Z',
                skus: [],
                attributes: [],
                aftersaleTemplate: null,
            }),
        } as ProductRpc
        const route = buildProductRoutes(rpc, createStore()).find((r) => r.path === PRODUCT_PATHS.publicProductDetail)
        if (route === undefined) throw new Error('缺少公开商品详情路由')
        const result = await route.handler(makeCtx(createProductScope, '{"id":1}'))
        expect(result.status).toBe(200)
        expect(result.payload).toMatchObject({
            result: { item: { title: '测试商品', suggestPrice: '9.90' } },
        })
        expect(JSON.stringify(result.payload)).not.toContain('tenantId')
    })

    it('场景、代理商、订单与支付公开端点均调用对应公开 RPC', async () => {
        const calls: string[] = []
        const sceneRoute = buildSceneRoutes(
            {
                publicProducts: async (tenantId, sceneId) => {
                    calls.push(`scene:${tenantId}:${sceneId}`)
                    return [
                        {
                            spuId: 1,
                            spuTitle: '商品A',
                            spuCode: 'A',
                            price: '8.80',
                            suggestPrice: '9.90',
                            cover: null,
                            isRecommend: false,
                            recommendSort: 0,
                            stock: 3,
                            soldCount: 1,
                        },
                    ]
                },
            } as SceneRpc,
            createStore(),
        ).find((r) => r.path === SCENE_PATHS.publicProductsList)
        const agentRoute = buildAgentRoutes(
            {
                publicScopes: async (tenantId, agentId) => {
                    calls.push(`agent:${tenantId}:${agentId}`)
                    return [{ id: 1, type: 1, refId: 2, refCode: null }]
                },
            } as AgentRpc,
            createStore(),
        ).find((r) => r.path === AGENT_PATHS.publicScopes)
        const orderRoute = buildOrderRoutes(
            {
                publicStatus: async (tenantId, orderNo) => {
                    calls.push(`order:${tenantId}:${orderNo}`)
                    return {
                        orderNo,
                        status: 2,
                        statusLabel: '待发货',
                        totalAmount: '9.90',
                        paidAmount: '9.90',
                        createdAt: '',
                        paidAt: null,
                        shippedAt: null,
                        finishedAt: null,
                        items: [],
                    }
                },
            } as OrderRpc,
            createStore(),
        ).find((r) => r.path === ORDER_PATHS.publicStatus)
        const paymentRoute = buildPaymentRoutes(
            {
                publicStatus: async (tenantId, outTradeNo) => {
                    calls.push(`payment:${tenantId}:${outTradeNo}`)
                    return { outTradeNo, status: 'PAID', amountCents: 990, paidAt: null, createdAt: '' }
                },
            } as PaymentRpc,
            createStore(),
            null,
        ).find((r) => r.path === PAYMENT_PATHS.publicStatus)

        if (!sceneRoute || !agentRoute || !orderRoute || !paymentRoute) throw new Error('缺少公开路由')
        const s = await sceneRoute.handler(makeCtx(createSceneScope, '{"sceneId":5}'))
        const a = await agentRoute.handler(makeCtx(createAgentScope, '{"agentId":3}'))
        const o = await orderRoute.handler(makeCtx(createOrderScope, '{"orderNo":"O1"}'))
        const p = await paymentRoute.handler(makeCtx(createPaymentScope, '{"outTradeNo":"O1"}'))
        expect([s.status, a.status, o.status, p.status]).toEqual([200, 200, 200, 200])
        expect(calls).toEqual(['scene:default:5', 'agent:default:3', 'order:default:O1', 'payment:default:O1'])
        expect(JSON.stringify(a.payload)).not.toContain('commissionRate')
        expect(JSON.stringify(o.payload)).not.toContain('receiverPhone')
        expect(JSON.stringify(p.payload)).not.toContain('transactionId')
    })

    it('公开端点契约常量与路由路径一致', () => {
        expect(ProductPublicEndpoint.PRODUCTS_LIST).toBe(`/product${PRODUCT_PATHS.publicProductsList}`)
        expect(ScenePublicEndpoint.PRODUCTS_LIST).toBe(`/scene${SCENE_PATHS.publicProductsList}`)
        expect(AgentPublicEndpoint.SCOPES).toBe(`/agent${AGENT_PATHS.publicScopes}`)
        expect(OrderPublicEndpoint.STATUS).toBe(`/order${ORDER_PATHS.publicStatus}`)
        expect(PaymentPublicEndpoint.STATUS).toBe(`/payment${PAYMENT_PATHS.publicStatus}`)
        expect(ProductEndpoint.PRODUCTS_LIST).toBe('/product/products/list')
        expect(SceneEndpoint.PRODUCTS_LIST).toBe('/scene/products/list')
        expect(AgentEndpoint.SCOPES_LIST).toBe('/agent/scopes/list')
        expect(OrderEndpoint.ORDERS_LIST).toBe('/order/orders/list')
        expect(PaymentEndpoint.PAYMENTS_LIST).toBe('/payment/payments/list')
    })
})
