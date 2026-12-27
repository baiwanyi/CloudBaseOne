/**
 * 周期三顾客态云端接口测试：校验 scene_token 身份推导、订单/地址/售后/物流/支付归属与脱敏约束。
 * 复用约定：内存 RPC 桩与可注入 fetcher 驱动，不连接数据库或微信真实接口。
 * 关键约束：不信任客户端传入的 tenant_id/customer_id；凭据缺失与令牌无效返回明确错误码。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { SceneCustomerError, verifySceneCustomer, type SceneCustomerVerifier } from '@packages/fn'
import { createLogisticsScope } from '../cloudfunctions/logistics/middleware'
import { createCustomerRoutes as createLogisticsCustomerRoutes } from '../cloudfunctions/logistics/routes/customer'
import { LOGISTICS_PATHS } from '../cloudfunctions/logistics/routes/shared'
import { createOrderScope } from '../cloudfunctions/order/middleware'
import { createCustomerRoutes as createOrderCustomerRoutes } from '../cloudfunctions/order/routes/customer'
import { ORDER_PATHS } from '../cloudfunctions/order/routes/shared'
import { createPaymentScope } from '../cloudfunctions/payment/middleware'
import { createCustomerRoutes as createPaymentCustomerRoutes } from '../cloudfunctions/payment/routes/customer'
import { PAYMENT_PATHS } from '../cloudfunctions/payment/routes/shared'
import { createProductScope } from '../cloudfunctions/product/middleware'
import { createCustomerRoutes as createProductCustomerRoutes } from '../cloudfunctions/product/routes/customer'
import { PRODUCT_PATHS } from '../cloudfunctions/product/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const TOKEN = 'a'.repeat(64)
const LOGIN_FETCHER = async (): Promise<Response> =>
    new Response(JSON.stringify({ openid: 'openid-1' }), { status: 200 })

interface ScopeLike {
    tenantId: number | null
    requestId: string
    startedAt: number
}

function makeCtx<TScope extends ScopeLike>(createScope: (seed: { requestId: string; startedAt: number }) => TScope, path: string, body: Record<string, unknown>) {
    const rawBody = JSON.stringify(body)
    const scope = createScope({ requestId: 'req-3', startedAt: NOW })
    scope.tenantId = 1
    return {
        request: {
            event: null,
            requestId: 'req-3',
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
        },
        scope,
        params: {},
    }
}

const productCtx = (path: string, body: Record<string, unknown>) => makeCtx(createProductScope, path, body)
const orderCtx = (path: string, body: Record<string, unknown>) => makeCtx(createOrderScope, path, body)
const logisticsCtx = (path: string, body: Record<string, unknown>) => makeCtx(createLogisticsScope, path, body)
const paymentCtx = (path: string, body: Record<string, unknown>) => makeCtx(createPaymentScope, path, body)

const verifier: SceneCustomerVerifier = async (input) => {
    if (input.sceneToken !== TOKEN || input.wxLoginCode !== 'wx-code') {
        throw new SceneCustomerError(401, 'SCENE_TOKEN_INVALID', '场景令牌无效或已过期')
    }
    return { tenantId: input.tenantId, customerId: 9, sceneCode: 'MALL001', openid: 'openid-1' }
}

const auth = { sceneToken: TOKEN, wxLoginCode: 'wx-code' }

const extraProductRpc = () => ({
    customerReviewCreate: vi.fn(async () => ({ id: 1 })),
    customerReviewFollowUp: vi.fn(async () => ({ id: 1 })),
    sensitiveCheck: vi.fn(async () => ({ level: 'PASS' })),
    memberConsentUpsert: vi.fn(async () => ({ id: 1 })),
    memberConsentList: vi.fn(async () => []),
    memberDataExport: vi.fn(async () => ({ customer: {} })),
    memberAnonymize: vi.fn(async () => ({ anonymized: true })),
    stockState: vi.fn(async () => ({ spuId: 1, stockState: 'SUFFICIENT' })),
    dailyLoginClaim: vi.fn(async () => ({ amount: 100, isIdempotent: false })),
    favoriteToggle: vi.fn(async () => ({ favorited: true })),
    favoriteList: vi.fn(async () => ({ items: [] })),
    viewHistoryAdd: vi.fn(async () => ({ refType: 'SPU', refId: 1 })),
    viewHistoryList: vi.fn(async () => []),
})

describe('顾客态数据库迁移与身份校验', () => {
    it('0086 与 0137 逐字一致，顾客态函数仅授 service_role', () => {
        expect(read('modules/miniprogram/database/schema/0086_miniprogram_customer.sql')).toBe(
            read('modules/miniprogram/database/migrations/0137_miniprogram_customer.sql'),
        )
        const sql = read('modules/miniprogram/database/schema/0086_miniprogram_customer.sql')
        for (const fn of ['mall_customer_orders', 'mall_customer_after_sales', 'mall_customer_logistics', 'mall_customer_order_id']) {
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${fn}`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${fn}`)
        }
    })

    it('verifySceneCustomer 由微信登录码推导 openid 并校验 scene_token 与租户绑定', async () => {
        const rdb = {
            rpc: vi.fn(async () => ({ data: { customerId: 9, sceneCode: 'MALL001' }, error: null })),
        }
        const result = await verifySceneCustomer(
            { tenantId: 1, sceneToken: TOKEN, wxLoginCode: 'wx-code' },
            { appId: 'wx-app', appSecret: 'wx-secret' },
            rdb,
            LOGIN_FETCHER,
        )
        expect(result).toEqual({ tenantId: 1, customerId: 9, sceneCode: 'MALL001', openid: 'openid-1' })
        expect(rdb.rpc).toHaveBeenCalledWith('scene_token_verify', {
            p_tenant_id: 1, p_scene_token: TOKEN, p_openid: 'openid-1',
        })
    })

    it('微信凭据缺失返回 503，令牌校验失败返回 401', async () => {
        const rdb = { rpc: vi.fn(async () => ({ data: null, error: null })) }
        await expect(verifySceneCustomer(
            { tenantId: 1, sceneToken: TOKEN, wxLoginCode: 'wx-code' },
            null,
            rdb,
            LOGIN_FETCHER,
        )).rejects.toMatchObject({ status: 503, code: 'WECHAT_CREDENTIALS_MISSING' })
        await expect(verifySceneCustomer(
            { tenantId: 1, sceneToken: TOKEN, wxLoginCode: 'wx-code' },
            { appId: 'wx-app', appSecret: 'wx-secret' },
            rdb,
            LOGIN_FETCHER,
        )).rejects.toMatchObject({ status: 401, code: 'SCENE_TOKEN_INVALID' })
    })
})

describe('A3 顾客态地址路由', () => {
    it('地址新增强制使用服务端推导的 customerId 并忽略客户端伪造值', async () => {
        const upsert = vi.fn(async () => ({ id: 1 }))
        const rpc = {
            customerAddressUpsert: upsert,
            customerAddressList: vi.fn(),
            customerAddressDelete: vi.fn(),
            ...extraProductRpc(),
        }
        const route = createProductCustomerRoutes(rpc, verifier).find(
            (item) => item.path === PRODUCT_PATHS.customerAddressUpsert,
        )
        const result = await route?.handler(productCtx(PRODUCT_PATHS.customerAddressUpsert, {
            ...auth,
            customerId: 999,
            tenantId: 999,
            receiver: '张三',
            phone: '13800138000',
            detail: '测试地址',
        }))
        expect(result?.status).toBe(200)
        expect(upsert).toHaveBeenCalledWith(1, expect.objectContaining({ customerId: 9, receiver: '张三' }))
    })

    it('地址列表与删除在完成身份校验后按顾客归属查询', async () => {
        const list = vi.fn(async () => ({ items: [] }))
        const remove = vi.fn(async () => ({ id: 1 }))
        const rpc = {
            customerAddressList: list,
            customerAddressDelete: remove,
            customerAddressUpsert: vi.fn(),
            ...extraProductRpc(),
        }
        const routes = createProductCustomerRoutes(rpc, verifier)
        await routes.find((item) => item.path === PRODUCT_PATHS.customerAddressList)?.handler(
            productCtx(PRODUCT_PATHS.customerAddressList, auth),
        )
        await routes.find((item) => item.path === PRODUCT_PATHS.customerAddressDelete)?.handler(
            productCtx(PRODUCT_PATHS.customerAddressDelete, { ...auth, id: 1 }),
        )
        expect(list).toHaveBeenCalledWith(1, 9)
        expect(remove).toHaveBeenCalledWith(1, { customerId: 9, id: 1 })
    })

    it('非法手机号与无效令牌分别返回 400 与 401', async () => {
        const routes = createProductCustomerRoutes({
            customerAddressList: vi.fn(),
            customerAddressUpsert: vi.fn(),
            customerAddressDelete: vi.fn(),
            ...extraProductRpc(),
        }, verifier)
        const route = routes.find((item) => item.path === PRODUCT_PATHS.customerAddressUpsert)
        await expect(route?.handler(productCtx(PRODUCT_PATHS.customerAddressUpsert, {
            ...auth, receiver: '张三', phone: 'bad', detail: '地址',
        }))).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(route?.handler(productCtx(PRODUCT_PATHS.customerAddressUpsert, {
            ...auth, sceneToken: 'b'.repeat(64), receiver: '张三', phone: '13800138000', detail: '地址',
        }))).rejects.toMatchObject({ status: 401 })
    })
})

describe('A3/A4 顾客态订单与售后路由', () => {
    it('订单列表与售后列表按服务端推导的 customerId 查询', async () => {
        const customerOrders = vi.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }))
        const customerAfterSales = vi.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }))
        const routes = createOrderCustomerRoutes({ customerOrders, customerAfterSales, afterSaleSubmit: vi.fn() }, verifier)
        await routes.find((item) => item.path === ORDER_PATHS.customerOrders)?.handler(
            orderCtx(ORDER_PATHS.customerOrders, { ...auth, status: 'COMPLETED' }),
        )
        await routes.find((item) => item.path === ORDER_PATHS.customerAfterSaleList)?.handler(
            orderCtx(ORDER_PATHS.customerAfterSaleList, auth),
        )
        expect(customerOrders).toHaveBeenCalledWith(1, 9, 'COMPLETED', 1, 20)
        expect(customerAfterSales).toHaveBeenCalledWith(1, 9, 1, 20)
    })

    it('售后申请按 customer:${id} 作为提交人以保证与后台审批人分离', async () => {
        const submit = vi.fn(async () => ({ id: 1 }))
        const routes = createOrderCustomerRoutes({
            customerOrders: vi.fn(), customerAfterSales: vi.fn(), afterSaleSubmit: submit,
        }, verifier)
        await routes.find((item) => item.path === ORDER_PATHS.customerAfterSaleSubmit)?.handler(
            orderCtx(ORDER_PATHS.customerAfterSaleSubmit, {
                ...auth, orderId: 7, type: 'REFUND_ONLY', reason: '商品问题',
            }),
        )
        expect(submit).toHaveBeenCalledWith(1, expect.objectContaining({
            orderId: 7, customerId: 9, submitBy: 'customer:9', type: 'REFUND_ONLY',
        }))
    })
})

describe('A4 物流与 A2 公开预支付归属校验', () => {
    it('物流查询按顾客归属，订单不属于该顾客返回 404', async () => {
        const delivery = vi.fn(async () => null)
        const routes = createLogisticsCustomerRoutes({ customerDelivery: delivery }, verifier)
        await expect(routes[0]?.handler(logisticsCtx(LOGISTICS_PATHS.customerDeliveryGet, {
            ...auth, orderNo: 'MALL1',
        }))).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
        expect(delivery).toHaveBeenCalledWith(1, 9, 'MALL1')
    })

    it('预支付校验订单归属，凭据缺失返回 503 且不调用统一下单', async () => {
        const unifiedOrder = vi.fn(async () => ({}))
        const routes = createPaymentCustomerRoutes({ customerOrderId: async () => 7, unifiedOrder }, null, verifier)
        await expect(routes[0]?.handler(paymentCtx(PAYMENT_PATHS.customerPrepay, {
            ...auth, orderNo: 'MALL1',
        }))).rejects.toMatchObject({ status: 503, code: 'WECHAT_PAY_CREDENTIALS_MISSING' })
        expect(unifiedOrder).not.toHaveBeenCalled()
    })
})
