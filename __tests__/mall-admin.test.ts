/**
 * 商城管理端点与前端页面测试：校验运费模板/顾客地址端点装配与处理器，以及换算纯函数、模块页面与菜单种子。
 * 复用约定：处理器以内存 RPC 桩驱动，纯函数直接调用；不连接数据库与浏览器。
 * 关键约束：管理端点五段守卫（product:read/update 或 member:read/update）；金额以元输入换算为整数分。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ProductRpc } from '../cloudfunctions/product/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { MallAdminEndpoint, type MallFreightTemplateItem, type CustomerAddressItem } from '../cloudfunctions/product/mall.contracts'
import { createProductScope, type ProductScope } from '../cloudfunctions/product/middleware/context'
import { buildRoutes } from '../cloudfunctions/product/routes'
import { PRODUCT_PATHS } from '../cloudfunctions/product/routes/shared'
import {
    buildFreightRule,
    centsToYuan,
    describeFreightRule,
    EMPTY_FREIGHT_FORM,
    toFreightForm,
    yuanToCents,
    type FreightFormData,
} from '../modules/mall/mall/pages/freight/hook/useMallFreight'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<ProductScope> {
    const scope = createProductScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/mall/freight/list',
        path: '/mall/freight/list',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
    return { request, scope, params: {} }
}

function routeOf(rpc: ProductRpc, path: string) {
    const route = buildRoutes(rpc).find((item) => item.path === path)
    if (route === undefined) throw new Error(`缺少路由：${path}`)
    return route
}

const FREIGHT_ITEM: MallFreightTemplateItem = {
    id: 1,
    name: '标准运费',
    rule: { kind: 'FIXED', baseFeeCents: 800, freeThresholdCents: 9900 },
    status: 1,
    isDefault: true,
    updatedAt: '2026-12-26T00:00:00Z',
}

const ADDRESS_ITEM: CustomerAddressItem = {
    id: 3,
    receiver: '张三',
    phone: '13800138000',
    region: '上海',
    detail: '浦东 1 号',
    isDefault: true,
    updatedAt: '2026-12-26T00:00:00Z',
}

describe('商城管理端点装配与处理器', () => {
    it('新增 5 条管理路由且契约前缀一致，RPC 方法调用对应 PG 函数', () => {
        const routes = buildRoutes({} as ProductRpc)
        expect(routes).toHaveLength(49)
        const paths = routes.map((route) => route.path)
        for (const path of [
            PRODUCT_PATHS.mallFreightList,
            PRODUCT_PATHS.mallFreightUpsert,
            PRODUCT_PATHS.mallAddressList,
            PRODUCT_PATHS.mallAddressUpsert,
            PRODUCT_PATHS.mallAddressDelete,
        ]) {
            expect(paths).toContain(path)
            expect(routes.find((route) => route.path === path)?.guards).toHaveLength(5)
        }
        expect(MallAdminEndpoint.FREIGHT_LIST).toBe(`/product${PRODUCT_PATHS.mallFreightList}`)
        expect(MallAdminEndpoint.FREIGHT_UPSERT).toBe(`/product${PRODUCT_PATHS.mallFreightUpsert}`)
        expect(MallAdminEndpoint.ADDRESS_LIST).toBe(`/product${PRODUCT_PATHS.mallAddressList}`)
        expect(MallAdminEndpoint.ADDRESS_UPSERT).toBe(`/product${PRODUCT_PATHS.mallAddressUpsert}`)
        expect(MallAdminEndpoint.ADDRESS_DELETE).toBe(`/product${PRODUCT_PATHS.mallAddressDelete}`)
        const rpcSource = read('cloudfunctions/product/lib/rpc.ts')
        for (const fn of [
            'mall_freight_template_list',
            'mall_freight_template_upsert',
            'customer_address_list',
            'customer_address_upsert',
            'customer_address_delete',
        ]) {
            expect(rpcSource).toContain(`'${fn}'`)
        }
        const shared = read('cloudfunctions/product/routes/shared.ts')
        expect(shared).toContain('createSessionGuard(PermissionCode.MEMBER_READ)')
        expect(shared).toContain('createSessionGuard(PermissionCode.MEMBER_UPDATE)')
    })

    it('运费模板列表与保存处理器透传租户并校验规则字段', async () => {
        const rpc = {} as ProductRpc
        const captured: unknown[] = []
        rpc.mallFreightTemplateList = async (tenantId) => {
            captured.push({ kind: 'list', tenantId })
            return { items: [FREIGHT_ITEM], empty: false }
        }
        rpc.mallFreightTemplateUpsert = async (tenantId, input) => {
            captured.push({ kind: 'upsert', tenantId, input })
            return FREIGHT_ITEM
        }
        const listResult = await routeOf(rpc, PRODUCT_PATHS.mallFreightList).handler(makeCtx('{}'))
        expect(listResult.status).toBe(200)
        expect(listResult.payload.result).toEqual({ items: [FREIGHT_ITEM], empty: false })
        expect(captured[0]).toEqual({ kind: 'list', tenantId: 1 })

        const upsertResult = await routeOf(rpc, PRODUCT_PATHS.mallFreightUpsert).handler(
            makeCtx(
                JSON.stringify({
                    name: ' 标准运费 ',
                    rule: { kind: 'FIXED', baseFeeCents: 800, freeThresholdCents: 9900 },
                    isDefault: true,
                    status: 1,
                    tenantId: 9,
                }),
            ),
        )
        expect(upsertResult.status).toBe(200)
        expect(captured[1]).toEqual({
            kind: 'upsert',
            tenantId: 1,
            input: {
                name: '标准运费',
                rule: { kind: 'FIXED', baseFeeCents: 800, freeThresholdCents: 9900 },
                isDefault: true,
                status: 1,
            },
        })
        await expect(
            routeOf(rpc, PRODUCT_PATHS.mallFreightUpsert).handler(
                makeCtx(JSON.stringify({ name: 'x', rule: { kind: 'FIXED', baseFeeCents: -1 } })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(
            routeOf(rpc, PRODUCT_PATHS.mallFreightUpsert).handler(
                makeCtx(JSON.stringify({ name: 'x', rule: { kind: 'BAD' } })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(
            routeOf(rpc, PRODUCT_PATHS.mallFreightUpsert).handler(
                makeCtx(JSON.stringify({ name: '', rule: { kind: 'FIXED' } })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })

    it('顾客地址列表/保存/删除处理器校验顾客 ID、手机号与对象 ID 并透传租户', async () => {
        const rpc = {} as ProductRpc
        const captured: unknown[] = []
        rpc.customerAddressList = async (tenantId, customerId) => {
            captured.push({ kind: 'list', tenantId, customerId })
            return { items: [ADDRESS_ITEM], empty: false }
        }
        rpc.customerAddressUpsert = async (tenantId, input) => {
            captured.push({ kind: 'upsert', tenantId, input })
            return ADDRESS_ITEM
        }
        rpc.customerAddressDelete = async (tenantId, input) => {
            captured.push({ kind: 'delete', tenantId, input })
            return { id: input.id, deleted: true }
        }
        const listResult = await routeOf(rpc, PRODUCT_PATHS.mallAddressList).handler(
            makeCtx(JSON.stringify({ customerId: 12, tenantId: 9 })),
        )
        expect(listResult.status).toBe(200)
        expect(captured[0]).toEqual({ kind: 'list', tenantId: 1, customerId: 12 })
        await expect(
            routeOf(rpc, PRODUCT_PATHS.mallAddressList).handler(makeCtx(JSON.stringify({ customerId: 0 }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })

        const upsertResult = await routeOf(rpc, PRODUCT_PATHS.mallAddressUpsert).handler(
            makeCtx(
                JSON.stringify({
                    customerId: 12,
                    receiver: '张三',
                    phone: '13800138000',
                    region: '上海',
                    detail: '浦东 1 号',
                    isDefault: true,
                    tenantId: 9,
                }),
            ),
        )
        expect(upsertResult.status).toBe(200)
        expect(captured[1]).toEqual({
            kind: 'upsert',
            tenantId: 1,
            input: {
                customerId: 12,
                receiver: '张三',
                phone: '13800138000',
                region: '上海',
                detail: '浦东 1 号',
                isDefault: true,
            },
        })
        await expect(
            routeOf(rpc, PRODUCT_PATHS.mallAddressUpsert).handler(
                makeCtx(JSON.stringify({ customerId: 12, receiver: '张三', phone: 'abc', detail: 'x' })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })

        const deleteResult = await routeOf(rpc, PRODUCT_PATHS.mallAddressDelete).handler(
            makeCtx(JSON.stringify({ customerId: 12, id: 3 })),
        )
        expect(deleteResult.status).toBe(200)
        expect(captured[2]).toEqual({ kind: 'delete', tenantId: 1, input: { customerId: 12, id: 3 } })
        await expect(
            routeOf(rpc, PRODUCT_PATHS.mallAddressDelete).handler(makeCtx(JSON.stringify({ customerId: 12 }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })
})

describe('运费金额换算与规则构建', () => {
    it('元与分互转按两位小数校验，非法输入返回 null', () => {
        expect(yuanToCents('8')).toBe(800)
        expect(yuanToCents('8.5')).toBe(850)
        expect(yuanToCents('8.55')).toBe(855)
        expect(yuanToCents('0')).toBe(0)
        expect(yuanToCents('')).toBeNull()
        expect(yuanToCents('-1')).toBeNull()
        expect(yuanToCents('1.234')).toBeNull()
        expect(yuanToCents('abc')).toBeNull()
        expect(yuanToCents('100000000')).toBeNull()
        expect(centsToYuan(800)).toBe('8.00')
        expect(centsToYuan(855)).toBe('8.55')
    })

    it('表单构建固定与按地区规则，缺地区或金额异常返回 null', () => {
        const fixed: FreightFormData = {
            ...EMPTY_FREIGHT_FORM,
            name: '标准',
            kind: 'FIXED',
            baseFeeYuan: '8',
            freeThresholdYuan: '99',
        }
        expect(buildFreightRule(fixed)).toEqual({ kind: 'FIXED', baseFeeCents: 800, freeThresholdCents: 9900 })
        const region: FreightFormData = {
            ...EMPTY_FREIGHT_FORM,
            name: '地区',
            kind: 'REGION',
            baseFeeYuan: '10',
            regionsText: '上海，北京, 广州',
        }
        expect(buildFreightRule(region)).toEqual({
            kind: 'REGION',
            baseFeeCents: 1000,
            regions: ['上海', '北京', '广州'],
        })
        expect(buildFreightRule({ ...region, regionsText: ' , ' })).toBeNull()
        expect(buildFreightRule({ ...region, baseFeeYuan: 'bad' })).toBeNull()
        expect(buildFreightRule({ ...fixed, freeThresholdYuan: '1.234' })).toBeNull()
    })

    it('规则描述与模板表单回填保持一致', () => {
        expect(describeFreightRule({ kind: 'FIXED', baseFeeCents: 800, freeThresholdCents: 9900 })).toBe(
            '固定运费：基础运费 ¥8.00，满 ¥99.00 免运费',
        )
        expect(describeFreightRule({ kind: 'REGION', baseFeeCents: 1000, regions: ['上海', '北京'] })).toBe(
            '按地区（2 个地区）：基础运费 ¥10.00',
        )
        expect(toFreightForm(FREIGHT_ITEM)).toEqual({
            name: '标准运费',
            kind: 'FIXED',
            baseFeeYuan: '8.00',
            freeThresholdYuan: '99.00',
            regionsText: '',
            isDefault: true,
            enabled: true,
        })
    })
})

describe('商城模块声明与页面', () => {
    it('模块声明分组 mall 且页面元数据受 product:read 保护', () => {
        const moduleSource = read('modules/mall/mall/module.ts')
        expect(moduleSource).toContain("name: 'mall'")
        expect(moduleSource).toContain("group: { key: 'mall', title: '商城', order: 53 }")
        const meta = read('modules/mall/mall/pages/freight/Freight.page.ts')
        expect(meta).toContain("group: 'mall'")
        expect(meta).toContain('ProductPermission.READ')
        expect(meta).toContain('isMenu: true')
    })

    it('菜单种子包含运费与地址路径、product:read 与已映射图标', () => {
        const seed = read('modules/mall/mall/database/seeds/0014_mall_menu_seed.sql')
        expect(seed).toContain("'/mall/freight'")
        expect(seed).toContain("'permission', 'product:read'")
        expect(seed).toContain("'groupKey', 'mall'")
        expect(seed).toContain("'groupTitle', '商城'")
        expect(seed).toContain("'groupOrder', '53'")
        expect(seed).toContain("'icon', 'Package'")
    })

    it('服务层覆盖五个管理端点路径，页面按权限键控制写操作', () => {
        const service = read('modules/mall/mall/services/mall.service.ts')
        expect(service).toContain("requestWithTenant<TData>('/product'")
        for (const path of ['/mall/freight/list', '/mall/freight/upsert', '/mall/address/list', '/mall/address/upsert', '/mall/address/delete']) {
            expect(service).toContain(`'${path}'`)
        }
        const page = read('modules/mall/mall/pages/freight/FreightPage.tsx')
        expect(page).toContain('PermissionCode.PRODUCT_UPDATE')
        expect(page).toContain('PermissionCode.MEMBER_UPDATE')
        expect(page).toContain('useMallFreight')
        expect(page).toContain('useMallAddresses')
    })
})
