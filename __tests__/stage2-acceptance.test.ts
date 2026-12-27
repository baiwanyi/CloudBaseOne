/**
 * 阶段 2 验收测试：校验运费计算、商城入口到公开详情的集成链路、公开字段白名单与地址归属安全审计及验收证据齐备。
 * 复用约定：读取 schema/测试/文档做静态审计，纯函数直接调用；集成链路以内存 RPC 桩驱动，不连接数据库与网络。
 * 关键约束：公开接口不暴露编码与成本；地址归属强制按 customer_id 过滤；阶段验收单缺失或章节不全视为失败。
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ProductRpc } from '../cloudfunctions/product/lib/rpc'
import type {
    MallAttributeItem,
    MallCategoryItem,
    MallDetailResult,
    MallHomeResult,
    MallProductDetail,
    MallProductSummaryItem,
} from '../cloudfunctions/product/mall.contracts'
import type { SceneRpc } from '../cloudfunctions/scene/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { createProductScope, type ProductScope } from '../cloudfunctions/product/middleware/context'
import { buildRoutes as buildProductRoutes } from '../cloudfunctions/product/routes'
import { PRODUCT_PATHS } from '../cloudfunctions/product/routes/shared'
import { createSceneScope, type SceneScope } from '../cloudfunctions/scene/middleware/context'
import { buildRoutes as buildSceneRoutes } from '../cloudfunctions/scene/routes'
import { SCENE_PATHS } from '../cloudfunctions/scene/routes/shared'
import { calculateFreightCents } from '../modules/mall/mall/freight'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const exists = (path: string): boolean => existsSync(resolve(process.cwd(), path))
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
    ownScopeTenant(scope)
    return { request: makeRequest(path, rawBody), scope, params: {} }
}

function ownScopeTenant(scope: SceneScope): void {
    scope.tenantId = 1
}

describe('阶段 2 运费计算', () => {
    it('固定运费与免运费门槛按整数分计算，门槛等于商品金额时免运费', () => {
        expect(calculateFreightCents({ kind: 'FIXED', baseFeeCents: 800 }, { goodsAmountCents: 1000 })).toBe(800)
        const withThreshold = { kind: 'FIXED' as const, baseFeeCents: 800, freeThresholdCents: 9900 }
        expect(calculateFreightCents(withThreshold, { goodsAmountCents: 9899 })).toBe(800)
        expect(calculateFreightCents(withThreshold, { goodsAmountCents: 9900 })).toBe(0)
        expect(calculateFreightCents(withThreshold, { goodsAmountCents: 12000 })).toBe(0)
        expect(calculateFreightCents({ baseFeeCents: 0 }, { goodsAmountCents: 100 })).toBe(0)
        expect(calculateFreightCents({}, { goodsAmountCents: 100 })).toBe(0)
        expect(calculateFreightCents(withThreshold, { goodsAmountCents: -1 })).toBeNull()
        expect(calculateFreightCents(withThreshold, { goodsAmountCents: 1.5 })).toBeNull()
        expect(calculateFreightCents({ kind: 'FIXED', baseFeeCents: -100 }, { goodsAmountCents: 100 })).toBeNull()
    })

    it('按地区运费仅匹配地区列表，未覆盖地区与空地区配置返回 null（不可配送）', () => {
        const rule = { kind: 'REGION' as const, baseFeeCents: 1000, regions: ['上海', '北京'], freeThresholdCents: 5000 }
        expect(calculateFreightCents(rule, { goodsAmountCents: 100, region: '上海' })).toBe(1000)
        expect(calculateFreightCents(rule, { goodsAmountCents: 5000, region: '北京' })).toBe(0)
        expect(calculateFreightCents(rule, { goodsAmountCents: 100, region: '广州' })).toBeNull()
        expect(calculateFreightCents(rule, { goodsAmountCents: 100 })).toBeNull()
        expect(calculateFreightCents(rule, { goodsAmountCents: 100, region: '  ' })).toBeNull()
        expect(calculateFreightCents({ kind: 'REGION', baseFeeCents: 500, regions: [] }, { goodsAmountCents: 100, region: '上海' })).toBeNull()
    })
})

describe('阶段 2 商城入口解析集成', () => {
    it('MALL 短码解析出目标租户后依次驱动商城首页、分类与详情（含统一空态）', async () => {
        const sceneResolved = { code: 'MALLSMOKE', codeType: 'MALL' as const, tenantId: 1, storeId: null, bizId: 42 }
        const sceneRpc = {} as SceneRpc
        sceneRpc.publicCodeResolve = async (code) => (code === 'MALLSMOKE' ? sceneResolved : null)
        const sceneRoute = buildSceneRoutes(sceneRpc).find((route) => route.path === SCENE_PATHS.publicCodeResolve)
        if (sceneRoute === undefined) throw new Error('缺少场景短码解析路由')
        const resolvedResponse = await sceneRoute.handler(
            makeSceneCtx(SCENE_PATHS.publicCodeResolve, JSON.stringify({ code: 'MALLSMOKE' })),
        )
        expect(resolvedResponse.status).toBe(200)
        const resolved = (resolvedResponse.payload.result as { item: typeof sceneResolved }).item
        expect(resolved).toEqual(sceneResolved)

        const categories: MallCategoryItem[] = [{ id: 1, parentId: null, name: '烘焙', image: null, sort: 1 }]
        const summary: MallProductSummaryItem = {
            id: 9,
            title: '商城商品',
            summary: '摘要',
            cover: null,
            images: [],
            suggestPriceCents: 1000,
            mallChannel: 'GENERAL',
            stock: 5,
        }
        const detail: MallProductDetail = {
            id: 9,
            title: '商城商品',
            summary: '摘要',
            details: null,
            categoryId: 1,
            categoryName: '烘焙',
            brandId: null,
            brandName: null,
            suggestPriceCents: 1000,
            cover: null,
            images: [],
            mallChannel: 'GENERAL',
            stock: 5,
            skuCount: 1,
            skus: [{ id: 1, specName: '规格', specValue: '{}', priceCents: 1000, stock: 5, image: null }],
            attributes: [] as MallAttributeItem[],
        }
        const homeResult: MallHomeResult = {
            categories,
            items: [summary],
            empty: false,
            emptyReason: null,
        }
        const tenantIds: number[] = []
        const productRpc = {} as ProductRpc
        productRpc.mallHome = async (tenantId, query) => {
            tenantIds.push(tenantId)
            expect(query).toEqual({ channel: 'GENERAL' })
            return homeResult
        }
        productRpc.mallCategory = async (tenantId, query) => {
            tenantIds.push(tenantId)
            expect(query).toEqual({ categoryId: 1, page: 1, pageSize: 20 })
            return { items: [summary], total: 1, page: 1, pageSize: 20, empty: false, emptyReason: null }
        }
        productRpc.mallDetail = async (tenantId, spuId) => {
            tenantIds.push(tenantId)
            const result: MallDetailResult =
                spuId === 9
                    ? { item: detail, empty: false, emptyReason: null }
                    : { item: null, empty: true, emptyReason: 'PRODUCT_NOT_AVAILABLE' }
            return result
        }
        const productRoutes = buildProductRoutes(productRpc)
        const homeRoute = productRoutes.find((route) => route.path === PRODUCT_PATHS.publicMallHome)
        const categoryRoute = productRoutes.find((route) => route.path === PRODUCT_PATHS.publicMallCategory)
        const detailRoute = productRoutes.find((route) => route.path === PRODUCT_PATHS.publicMallDetail)
        if (homeRoute === undefined || categoryRoute === undefined || detailRoute === undefined) {
            throw new Error('缺少商城公开路由')
        }
        const tenantPath = JSON.stringify({ channel: 'GENERAL', tenantId: resolved.tenantId })
        const homeResponse = await homeRoute.handler(makeProductCtx(PRODUCT_PATHS.publicMallHome, tenantPath))
        expect(homeResponse.status).toBe(200)
        expect(homeResponse.payload.result).toEqual(homeResult)
        const categoryResponse = await categoryRoute.handler(
            makeProductCtx(PRODUCT_PATHS.publicMallCategory, JSON.stringify({ categoryId: 1, tenantId: resolved.tenantId })),
        )
        expect(categoryResponse.payload.result).toMatchObject({ total: 1, empty: false })
        const detailResponse = await detailRoute.handler(
            makeProductCtx(PRODUCT_PATHS.publicMallDetail, JSON.stringify({ spuId: 9, tenantId: resolved.tenantId })),
        )
        expect(detailResponse.payload.result).toEqual({ item: detail, empty: false, emptyReason: null })
        const missingResponse = await detailRoute.handler(
            makeProductCtx(PRODUCT_PATHS.publicMallDetail, JSON.stringify({ spuId: 404 })),
        )
        expect(missingResponse.payload.result).toEqual({
            item: null,
            empty: true,
            emptyReason: 'PRODUCT_NOT_AVAILABLE',
        })
        expect(tenantIds).toEqual([1, 1, 1, 1])
    })
})

describe('阶段 2 安全审计', () => {
    it('商城公开字段白名单不返回编码与成本，公开路由不读取请求体租户', () => {
        const mallSql = read('modules/mall/mall/database/schema/0040_mall_rpc.sql')
        expect(mallSql).toContain('p.status = 1 AND p.mall_visible')
        const detailStart = mallSql.indexOf('CREATE OR REPLACE FUNCTION public.mall_detail')
        const detailEnd = mallSql.indexOf('CREATE OR REPLACE FUNCTION public.mall_freight_template_list')
        const detailSql = mallSql.slice(detailStart, detailEnd)
        expect(detailSql).not.toContain('p.code')
        expect(detailSql).not.toContain('s.code')
        expect(detailSql).not.toContain("'cost")
        expect(detailSql).not.toContain('cost_cents')

        const productPublic = read('modules/mall/product/database/schema/0011_product_public_rpc.sql')
        const getStart = productPublic.indexOf('CREATE OR REPLACE FUNCTION public.product_public_product_get')
        const getEnd = productPublic.indexOf('CREATE OR REPLACE FUNCTION public.product_public_attributes')
        const getSql = productPublic.slice(getStart, getEnd)
        expect(getSql).toContain("'suggestPriceCents'")
        expect(getSql).not.toContain('cost')
        const listStart = productPublic.indexOf('CREATE OR REPLACE FUNCTION public.product_public_products_list')
        const listSql = productPublic.slice(listStart, getStart)
        expect(listSql).toContain("'suggestPriceCents'")
        expect(listSql).not.toContain('cost')

        const publicRouteSource =
            read('cloudfunctions/product/routes/public.ts') + read('cloudfunctions/product/routes/mall.ts')
        expect(publicRouteSource).toContain('requireTenant(ctx.scope)')
        expect(publicRouteSource).not.toMatch(/input\.tenantId|payload\.tenantId/u)
        const scenePublic = read('cloudfunctions/scene/routes/public.ts')
        expect(scenePublic).toContain('SCENE_INVALID')
    })

    it('顾客地址读写按 customer_id 强归属且表启用 RLS 与默认地址唯一', () => {
        const sql = read('modules/mall/mall/database/schema/0040_mall_rpc.sql')
        const listStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.customer_address_list')
        const upsertStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.customer_address_upsert')
        const deleteStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.customer_address_delete')
        const quotaStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.quota_counter_get')
        const listSql = sql.slice(listStart, upsertStart)
        const upsertSql = sql.slice(upsertStart, deleteStart)
        const deleteSql = sql.slice(deleteStart, quotaStart)
        expect(listSql).toContain('a.tenant_id = p_tenant_id AND a.customer_id = p_customer_id')
        expect(upsertSql).toContain('a.tenant_id = p_tenant_id AND a.customer_id = v_customer AND a.id = v_id')
        expect(upsertSql).toContain('a.tenant_id = p_tenant_id AND a.customer_id = v_customer AND a.is_default')
        expect(deleteSql).toContain('a.tenant_id = p_tenant_id AND a.customer_id = v_customer AND a.id = v_id')
        const domain = read('modules/mall/mall/database/schema/0039_mall_domain.sql')
        expect(domain).toContain("'customer_address'")
        expect(domain).toContain('uq_customer_address_default')
        expect(domain).toContain("ck_customer_address_phone CHECK (phone ~ '^[0-9+\\- ]{5,32}$')")
    })

    it('订单退款、库存、支付、物流回调与积分计费验收证据齐备', () => {
        const orderRefund = read('__tests__/order-refund-flow.test.ts')
        expect(orderRefund).toContain('退款申请推进订单至 5 并固化 from_status')
        expect(orderRefund).toContain('发货幂等分支与导出审计')
        expect(orderRefund).toContain('前端动作白名单不再提供直接流转到退款中或已退款')
        const orderInventory = read('__tests__/order-inventory-switch.test.ts')
        expect(orderInventory).toContain('订单创建、回滚改走库存域并输出 storeId')
        const payment = read('__tests__/payment-reconciliation.test.ts')
        expect(payment).toContain('标记函数仅 OPEN 转终态且同状态幂等')
        expect(payment).toContain('统一下单在 ALIPAY 渠道下直接拒绝且不调用 RPC')
        const inventory = read('__tests__/inventory-function.test.ts')
        expect(inventory).toContain('装配 12 条 POST 端点')
        expect(inventory).toContain('配方按版本保存并校验成品物料')
        const logistics = read('__tests__/logistics-callback.test.ts')
        expect(logistics).toContain('签名错误、参数缺失与超出 5 分钟的时间戳均返回 401')
        expect(logistics).toContain('未命中归属或状态流转被忽略时返回 200 忽略回执')
        for (const path of [
            '__tests__/credit-domain.test.ts',
            '__tests__/credit-function.test.ts',
            '__tests__/credit-pack-reconcile.test.ts',
            '__tests__/credit-module.test.ts',
            '__tests__/order-credit.test.ts',
            '__tests__/mall-domain.test.ts',
            '__tests__/mall-routes.test.ts',
            '__tests__/mall-admin.test.ts',
            '__tests__/auditor-daily-snapshot.test.ts',
            '__tests__/ops-snapshot.test.ts',
            '__tests__/ops-cleanup.test.ts',
            '__tests__/notify-wechat.test.ts',
            '__tests__/service-file.test.ts',
            '__tests__/public-apis.test.ts',
        ]) {
            expect(exists(path)).toBe(true)
            expect(read(path)).toContain("describe('")
        }
    })

    it('阶段 2 验收单存在并覆盖验收方法、任务明细、M2 门禁与遗留项', () => {
        const path = 'docs/acceptance-stage2.md'
        expect(exists(path)).toBe(true)
        const doc = read(path)
        expect(doc).toContain('阶段 2 验收单')
        expect(doc).toContain('__tests__/stage2-acceptance.test.ts')
        expect(doc).toContain('自动化命令结果')
        expect(doc).toContain('任务验收明细')
        expect(doc).toContain('M2 门禁')
        expect(doc).toContain('遗留项与阻塞')
        expect(doc).toContain('pnpm run typecheck')
        expect(doc).toContain('pnpm run cloudbase:verify')
    })
})
