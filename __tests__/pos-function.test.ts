/**
 * 收银台测试：校验 0075/0076 同步、折扣权限顺序、超限二次授权与 Web 收银台装配。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：折扣与抹零权限由服务端校验，超限返回 AUTHORIZATION_REQUIRED；申请与授权身份取会话 uid。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { OrderRpc } from '../cloudfunctions/order/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { createOrderScope, type OrderScope } from '../cloudfunctions/order/middleware'
import { OrderEndpoint } from '../cloudfunctions/order/order.contracts'
import { buildRoutes } from '../cloudfunctions/order/routes'
import { posAuthorizationDecideSchema, posCheckoutPreviewSchema, posPolicyUpsertSchema } from '../cloudfunctions/order/routes/fields'
import { ORDER_PATHS } from '../cloudfunctions/order/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<OrderScope> {
    const scope = createOrderScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-cashier'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/pos/checkout/preview',
            path: '/pos/checkout/preview',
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

describe('收银台数据模型', () => {
    it('0075/0126 与 0076/0127 逐字同步，权限表 FORCE RLS 且二次授权双人分离', () => {
        const domain = read('modules/mall/order/database/schema/0075_pos_domain.sql')
        const rpc = read('modules/mall/order/database/schema/0076_pos_rpc.sql')
        expect(domain).toBe(read('modules/mall/order/database/migrations/0126_pos_domain.sql'))
        expect(rpc).toBe(read('modules/mall/order/database/migrations/0127_pos_rpc.sql'))
        expect(domain).toContain("EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl)")
        expect(domain).toContain('CONSTRAINT uq_pos_second_auth_no UNIQUE (tenant_id, order_no)')
        expect(domain).toContain('authorized_by <> requested_by')
        expect(rpc).toContain('AUTHORIZATION_REQUIRED')
        expect(rpc).toContain('v_round_applied := LEAST(v_round, v_after_order % 100)')
        expect(rpc).toContain("v_role NOT IN ('tenant_owner', 'platform_admin')")
    })
})

describe('收银台接口与页面', () => {
    it('字段校验拒绝非法折扣、抹零与授权角色', () => {
        const base = { roleCode: 'cashier', items: [{ skuId: 1, quantity: 1 }] }
        expect(posCheckoutPreviewSchema.safeParse(base).success).toBe(true)
        expect(posCheckoutPreviewSchema.safeParse({ ...base, orderDiscountMilli: 1001 }).success).toBe(false)
        expect(posCheckoutPreviewSchema.safeParse({ ...base, roundCents: 100 }).success).toBe(false)
        expect(posPolicyUpsertSchema.safeParse({ roleCode: 'cashier', maxRoundCents: 99 }).success).toBe(true)
        expect(posAuthorizationDecideSchema.safeParse({ orderNo: 'P1', approved: true, authorizedBy: 'a', authorizerRole: 'cashier' }).success).toBe(false)
    })

    it('契约端点与装配路径一致，总路由 24 条且五段守卫', () => {
        expect(OrderEndpoint.POS_CHECKOUT_PREVIEW).toBe(`/order${ORDER_PATHS.posCheckoutPreview}`)
        expect(OrderEndpoint.POS_AUTHORIZATION_DECIDE).toBe(`/order${ORDER_PATHS.posAuthorizationDecide}`)
        const routes = buildRoutes({} as OrderRpc)
        expect(routes).toHaveLength(24)
        for (const path of Object.values(ORDER_PATHS).filter((item) => item.startsWith('/pos/'))) {
            expect(routes.find((item) => item.path === path)?.guards?.length).toBe(5)
        }
    })

    it('二次授权申请与审批身份取会话 uid，试算参数透传', async () => {
        const rpc = {} as OrderRpc
        let requestPayload: unknown = null
        let decidePayload: unknown = null
        let previewInput: unknown = null
        rpc.posAuthorizationRequest = async (tenantId, input) => {
            requestPayload = { tenantId, ...input }
            return { id: 1, status: 0 }
        }
        rpc.posAuthorizationDecide = async (tenantId, input) => {
            decidePayload = { tenantId, ...input }
            return { status: 1 }
        }
        rpc.posCheckoutPreview = async (tenantId, input) => {
            previewInput = { tenantId, ...input }
            return { payableCents: 1705 }
        }
        const routes = buildRoutes(rpc)
        const request = routes.find((item) => item.path === ORDER_PATHS.posAuthorizationRequest)
        const decide = routes.find((item) => item.path === ORDER_PATHS.posAuthorizationDecide)
        const preview = routes.find((item) => item.path === ORDER_PATHS.posCheckoutPreview)
        if (request === undefined || decide === undefined || preview === undefined) throw new Error('缺少收银路由')
        const r1 = await request.handler(makeCtx(JSON.stringify({ orderNo: 'P1', requestedBy: 'forged' })))
        expect(r1.status).toBe(200)
        expect(requestPayload).toEqual({ tenantId: 1, orderNo: 'P1', requestedBy: 'uid-cashier' })
        const r2 = await decide.handler(
            makeCtx(JSON.stringify({ orderNo: 'P1', approved: true, authorizedBy: 'forged', authorizerRole: 'tenant_owner' })),
        )
        expect(r2.status).toBe(200)
        expect(decidePayload).toEqual({
            tenantId: 1, orderNo: 'P1', approved: true, authorizedBy: 'uid-cashier', authorizerRole: 'tenant_owner',
        })
        const r3 = await preview.handler(makeCtx(JSON.stringify({ roleCode: 'cashier', scanMode: 'SCAN', items: [{ skuId: 1, quantity: 1 }] })))
        expect(r3.status).toBe(200)
        expect(previewInput).toEqual({
            tenantId: 1, roleCode: 'cashier', scanMode: 'SCAN', items: [{ skuId: 1, quantity: 1 }],
        })
        await expect(preview.handler(makeCtx('{"roleCode":"cashier","items":[]}'))).rejects.toMatchObject({ status: 400 })
    })

    it('Web 收银台页、服务与菜单种子齐备且按 order:update 授权', () => {
        const meta = read('modules/mall/order/pages/pos/Pos.page.ts')
        const page = read('modules/mall/order/pages/pos/PosPage.tsx')
        const service = read('modules/mall/order/services/pos.service.ts')
        const seed = read('modules/mall/order/database/seeds/0009_pos_menu_seed.sql')
        expect(meta).toContain('OrderPermission.UPDATE')
        expect(page).toContain('posService.preview')
        expect(page).toContain('超限二次授权')
        expect(service).toContain("'/pos/checkout/preview'")
        expect(seed).toContain("('/order/pos', 'permission', 'order:update')")
    })
})
