/**
 * 商城 6.2 结算与下单测试：校验 0042/0093 同步、订单商城字段约束、服务端重算口径与公开路由的场景码解析。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：租户与门店由 MALL 场景码解析；商品价格、库存与运费由服务端重算；地址快照由结算结果提供。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { OrderRpc } from '../cloudfunctions/order/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { createOrderScope, type OrderScope } from '../cloudfunctions/order/middleware'
import { OrderPublicEndpoint, type MallCheckoutResult } from '../cloudfunctions/order/order.contracts'
import { buildRoutes } from '../cloudfunctions/order/routes'
import { mallCheckoutSchema, mallOrderCreateSchema } from '../cloudfunctions/order/routes/fields'
import { ORDER_PATHS } from '../cloudfunctions/order/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = new Date('2026-12-26T00:00:00Z')

const PREVIEW: MallCheckoutResult = {
    storeId: 42,
    channel: 'MALL',
    fulfillmentType: 'express',
    items: [
        {
            spuId: 11,
            skuId: 21,
            spuTitle: '测试商品',
            skuName: '默认',
            priceCents: 1200,
            quantity: 2,
            totalCents: 2400,
            stock: 8,
        },
    ],
    goodsAmountCents: 2400,
    freightFeeCents: 500,
    payableAmountCents: 2900,
    addressSnapshot: { receiver: '张三', phone: '13800138000', region: '上海市', detail: '浦东 1 号' },
}

function makeCtx(rawBody: string): RouteContext<OrderScope> {
    const scope = createOrderScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return {
        request: {
            method: 'POST',
            rawPath: '/public/mall/checkout',
            path: '/public/mall/checkout',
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

const VALID_CHECKOUT = {
    sceneCode: 'MALL2026',
    customerId: 7,
    address: { receiver: '张三', phone: '13800138000', region: '上海市', detail: '浦东 1 号' },
    items: [{ skuId: 21, quantity: 2 }],
}

describe('商城 6.2 数据模型与结算 RPC', () => {
    it('0042 与 0093 逐字同步，orders 增量字段与约束完整', () => {
        const sql = read('modules/mall/mall/database/schema/0042_mall_order.sql')
        expect(sql).toBe(read('modules/mall/mall/database/migrations/0093_mall_order.sql'))
        for (const column of [
            'channel',
            'fulfillment_type',
            'address_snapshot',
            'freight_fee_cents',
            'goods_amount_cents',
        ]) {
            expect(sql).toContain(`ADD COLUMN IF NOT EXISTS ${column}`)
        }
        expect(sql).toContain("CHECK (channel IN ('POS', 'DELIVERY', 'MALL'))")
        expect(sql).toContain("CHECK (fulfillment_type IS NULL OR fulfillment_type = 'express')")
        expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_orders_channel')
    })

    it('运费重算与结算试算函数仅授 service_role，校验商城可见与门店库存', () => {
        const sql = read('modules/mall/mall/database/schema/0042_mall_order.sql')
        for (const signature of [
            '_mall_freight_calculate(bigint, text, bigint)',
            'mall_checkout_preview(bigint, jsonb)',
            'order_create(bigint, jsonb)',
        ]) {
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
        expect(sql).toContain('SET search_path = pg_catalog, cbos')
        expect(sql).toContain('SELECT p.mall_visible INTO v_mall_visible')
        expect(sql).toContain('FROM cbos.sku_store_stock AS s')
        expect(sql).toContain("'STOCK_INSUFFICIENT'")
        expect(sql).toContain("'NOT_DELIVERABLE'")
        expect(sql).toContain("'PRODUCT_NOT_AVAILABLE'")
        expect(sql).toContain('v_threshold IS NOT NULL AND v_threshold > 0 AND p_goods_amount_cents >= v_threshold')
        expect(sql).toContain('v_regions ? v_region')
        expect(sql).toContain('v_total := v_goods + v_freight')
        expect(sql).toContain('v_channel = \'MALL\'')
    })
})

describe('商城结算与下单字段校验', () => {
    it('结算试算要求场景码、顾客、地址与合法购物车行', () => {
        expect(mallCheckoutSchema.safeParse(VALID_CHECKOUT).success).toBe(true)
        expect(mallCheckoutSchema.safeParse({ ...VALID_CHECKOUT, addressId: 3 }).success).toBe(true)
        expect(mallCheckoutSchema.safeParse({ ...VALID_CHECKOUT, sceneCode: 'A B' }).success).toBe(false)
        expect(mallCheckoutSchema.safeParse({ ...VALID_CHECKOUT, address: undefined }).success).toBe(false)
        expect(
            mallCheckoutSchema.safeParse({
                ...VALID_CHECKOUT,
                address: { ...VALID_CHECKOUT.address, phone: 'abc' },
            }).success,
        ).toBe(false)
        expect(mallCheckoutSchema.safeParse({ ...VALID_CHECKOUT, items: [] }).success).toBe(false)
        expect(
            mallCheckoutSchema.safeParse({ ...VALID_CHECKOUT, items: [{ skuId: 21, quantity: 1000 }] }).success,
        ).toBe(false)
    })

    it('商城下单在结算字段基础上要求订单号', () => {
        expect(mallOrderCreateSchema.safeParse({ ...VALID_CHECKOUT, orderNo: 'M100' }).success).toBe(true)
        expect(mallOrderCreateSchema.safeParse(VALID_CHECKOUT).success).toBe(false)
        expect(mallOrderCreateSchema.safeParse({ ...VALID_CHECKOUT, orderNo: '' }).success).toBe(false)
    })
})

describe('商城公开结算与下单路由', () => {
    it('契约端点与装配路径一致，公开守卫仅限流与租户', () => {
        expect(OrderPublicEndpoint.MALL_CHECKOUT).toBe(`/order${ORDER_PATHS.publicMallCheckout}`)
        expect(OrderPublicEndpoint.MALL_ORDER_CREATE).toBe(`/order${ORDER_PATHS.publicMallOrderCreate}`)
        const routes = buildRoutes({} as OrderRpc)
        expect(routes).toHaveLength(24)
        const checkout = routes.find((item) => item.path === ORDER_PATHS.publicMallCheckout)
        const create = routes.find((item) => item.path === ORDER_PATHS.publicMallOrderCreate)
        if (checkout === undefined || create === undefined) throw new Error('缺少商城公开路由')
        expect(checkout.method).toBe('POST')
        expect(create.method).toBe('POST')
        expect(checkout.guards?.length).toBe(2)
        expect(create.guards?.length).toBe(2)
    })

    it('结算解析 MALL 场景码租户与门店，忽略请求体 tenantId 与 storeId', async () => {
        const rpc = {} as OrderRpc
        let captured: { tenantId: number; payload: unknown } | null = null
        rpc.sceneCodeResolve = async () => ({
            code: 'MALL2026',
            codeType: 'MALL',
            tenantId: 3,
            storeId: 9,
            bizId: 42,
        })
        rpc.mallCheckoutPreview = async (tenantId, payload) => {
            captured = { tenantId, payload }
            return PREVIEW
        }
        const routes = buildRoutes(rpc)
        const checkout = routes.find((item) => item.path === ORDER_PATHS.publicMallCheckout)
        if (checkout === undefined) throw new Error('缺少商城结算路由')
        const response = await checkout.handler(
            makeCtx(JSON.stringify({ ...VALID_CHECKOUT, tenantId: 99, storeId: 99, addressId: 8 })),
        )
        expect(response.status).toBe(200)
        expect(captured).not.toBeNull()
        expect(captured).toEqual({
            tenantId: 3,
            payload: {
                customerId: 7,
                storeId: 42,
                addressId: 8,
                address: VALID_CHECKOUT.address,
                items: [{ skuId: 21, quantity: 2 }],
            },
        })
    })

    it('下单以服务端快照构造商城订单并传 channel=MALL 与 express 履约', async () => {
        const rpc = {} as OrderRpc
        let created: { tenantId: number; input: unknown } | null = null
        rpc.sceneCodeResolve = async () => ({
            code: 'MALL2026',
            codeType: 'MALL',
            tenantId: 3,
            storeId: 9,
            bizId: 42,
        })
        rpc.mallCheckoutPreview = async () => PREVIEW
        rpc.orderCreate = async (tenantId, input) => {
            created = { tenantId, input }
            return { id: 100, orderNo: 'M100', totalAmountCents: 2900, isIdempotent: false }
        }
        const routes = buildRoutes(rpc)
        const create = routes.find((item) => item.path === ORDER_PATHS.publicMallOrderCreate)
        if (create === undefined) throw new Error('缺少商城下单路由')
        const response = await create.handler(
            makeCtx(JSON.stringify({ ...VALID_CHECKOUT, orderNo: 'M100', tenantId: 99, storeId: 99 })),
        )
        expect(response.status).toBe(200)
        expect(created).toEqual({
            tenantId: 3,
            input: {
                orderNo: 'M100',
                storeId: 42,
                customerId: 7,
                channel: 'MALL',
                fulfillmentType: 'express',
                addressSnapshot: PREVIEW.addressSnapshot,
                items: [{ skuId: 21, quantity: 2 }],
                receiverName: '张三',
                receiverPhone: '13800138000',
                receiverAddr: '上海市 浦东 1 号',
            },
        })
    })

    it('场景码无效、停用或非 MALL 类型统一 404 SCENE_INVALID', async () => {
        const rpc = {} as OrderRpc
        rpc.sceneCodeResolve = async () => null
        const routes = buildRoutes(rpc)
        const checkout = routes.find((item) => item.path === ORDER_PATHS.publicMallCheckout)
        const create = routes.find((item) => item.path === ORDER_PATHS.publicMallOrderCreate)
        if (checkout === undefined || create === undefined) throw new Error('缺少商城公开路由')
        const payload = JSON.stringify({ ...VALID_CHECKOUT, orderNo: 'M100' })
        await expect(checkout.handler(makeCtx(payload))).rejects.toMatchObject({
            status: 404,
            code: 'SCENE_INVALID',
        })
        await expect(create.handler(makeCtx(payload))).rejects.toMatchObject({
            status: 404,
            code: 'SCENE_INVALID',
        })
        rpc.sceneCodeResolve = async () => ({
            code: 'MALL2026',
            codeType: 'MERCHANT_HOME',
            tenantId: 3,
            storeId: 9,
            bizId: 42,
        })
        await expect(checkout.handler(makeCtx(payload))).rejects.toMatchObject({
            status: 404,
            code: 'SCENE_INVALID',
        })
    })
})
