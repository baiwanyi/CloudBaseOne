/**
 * 支付对账差异处理与渠道校验测试：校验 0061 迁移一致、对账标记路由与处理器、支付宝渠道拦截。
 * 复用约定：读取 schema 与迁移做静态一致性断言；处理器以内存 RPC 桩驱动，不连数据库。
 * 关键约束：reconciliation_resolve 仅允许 OPEN 转终态且同状态幂等；ALIPAY 统一下单在调用 RPC 前拒绝。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PaymentRpc } from '../cloudfunctions/payment/lib/rpc'
import type { PaymentScope } from '../cloudfunctions/payment/middleware/context'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { createPaymentScope } from '../cloudfunctions/payment/middleware/context'
import { RECONCILIATION_STATUS_LABELS } from '../cloudfunctions/payment/payment.contracts'
import { buildRoutes } from '../cloudfunctions/payment/routes'
import { PAYMENT_PATHS } from '../cloudfunctions/payment/routes/shared'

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
        rawPath: '/reconciliation/resolve',
        path: '/reconciliation/resolve',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function makeCtx(rawBody: string): RouteContext<PaymentScope> {
    const scope = createPaymentScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return { request: makeRequest(rawBody), scope, params: {} }
}

describe('支付对账差异标记 SQL 与迁移', () => {
    it('0061 迁移重放最终态函数并与 schema 保持一致', () => {
        const schema = read('modules/mall/payment/database/schema/0002_payment_rpc.sql')
        const domain = read('modules/mall/payment/database/schema/0001_payment_domain.sql')
        const migration = read('modules/mall/payment/database/migrations/0061_payment_reconciliation_resolve.sql')
        for (const name of ['reconciliation_list', 'reconciliation_resolve']) {
            expect(migration).toContain(extractFunction(schema, name))
        }
        expect(migration).toContain('ALTER TABLE cbos.reconciliation_log ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ NULL;')
        expect(migration).toContain('ALTER TABLE cbos.reconciliation_log ADD COLUMN IF NOT EXISTS resolved_by TEXT NULL;')
        expect(migration).toContain('ALTER TABLE cbos.reconciliation_log ADD COLUMN IF NOT EXISTS note TEXT NULL;')
        expect(migration).toContain('ck_reconciliation_status')
        expect(migration).toContain('REVOKE ALL ON FUNCTION public.reconciliation_resolve (bigint, bigint, text, text, text) FROM PUBLIC;')
        expect(migration).toContain('GRANT EXECUTE ON FUNCTION public.reconciliation_resolve (bigint, bigint, text, text, text) TO service_role;')
        expect(domain).toMatch(/resolved_at\s+TIMESTAMPTZ NULL/u)
        expect(domain).toMatch(/resolved_by\s+TEXT NULL/u)
        expect(domain).toMatch(/note\s+TEXT NULL/u)
        expect(domain).toContain("CONSTRAINT ck_reconciliation_status CHECK (status IN ('OPEN', 'RESOLVED', 'IGNORED'))")
    })

    it('列表支持状态筛选与处理字段输出，标记函数仅 OPEN 转终态且同状态幂等', () => {
        const schema = read('modules/mall/payment/database/schema/0002_payment_rpc.sql')
        const listFn = extractFunction(schema, 'reconciliation_list')
        expect(listFn).toContain("v_status TEXT := NULLIF(p_query->>'status', '')")
        expect(listFn).toContain('AND (v_status IS NULL OR l.status = v_status)')
        expect(listFn).toContain("'resolvedAt'")
        expect(listFn).toContain("'resolvedBy'")
        expect(listFn).toContain("'note'")
        const resolveFn = extractFunction(schema, 'reconciliation_resolve')
        expect(resolveFn).toContain('FOR UPDATE')
        expect(resolveFn).toContain('IF v_row.status = v_status THEN')
        expect(resolveFn).toContain("'isIdempotent', true")
        expect(resolveFn).toContain("IF v_row.status <> 'OPEN' THEN")
        expect(resolveFn).toContain("WHERE l.tenant_id = p_tenant_id AND l.id = p_id AND l.status = 'OPEN'")
        expect(resolveFn).toContain("v_status NOT IN ('RESOLVED', 'IGNORED')")
    })

    it('对账状态契约标签覆盖三种状态', () => {
        expect(Object.keys(RECONCILIATION_STATUS_LABELS).sort()).toEqual(['IGNORED', 'OPEN', 'RESOLVED'])
        expect(RECONCILIATION_STATUS_LABELS.OPEN).toBe('待处理')
        expect(RECONCILIATION_STATUS_LABELS.RESOLVED).toBe('已处理')
        expect(RECONCILIATION_STATUS_LABELS.IGNORED).toBe('已忽略')
    })
})

describe('支付对账处理与渠道守卫路由', () => {
    it('路由装配 15 条且对账标记走写守卫', () => {
        const routes = buildRoutes({} as PaymentRpc, null)
        expect(routes).toHaveLength(15)
        const route = routes.find((item) => item.path === PAYMENT_PATHS.reconciliationResolve)
        if (route === undefined) throw new Error('缺少对账标记路由')
        expect(route.method).toBe('POST')
        expect(route.guards?.length).toBe(5)
    })

    it('对账标记处理器透传租户、状态与操作人，非法入参归一 400', async () => {
        const rpc = {} as PaymentRpc
        let captured: unknown = null
        rpc.reconciliationResolve = async (tenantId, input) => {
            captured = { tenantId, input }
            return {
                id: 3,
                status: 'RESOLVED',
                resolvedAt: '2026-12-26T00:00:00Z',
                resolvedBy: 'uid-1',
                note: '核对完成',
                isIdempotent: false,
            }
        }
        const route = buildRoutes(rpc, null).find((item) => item.path === PAYMENT_PATHS.reconciliationResolve)
        if (route === undefined) throw new Error('缺少对账标记路由')
        const result = await route.handler(
            makeCtx(JSON.stringify({ id: 3, status: 'RESOLVED', note: '核对完成', tenantId: 9 })),
        )
        expect(result.status).toBe(200)
        expect(captured).toEqual({
            tenantId: 1,
            input: { id: 3, status: 'RESOLVED', note: '核对完成', operator: 'uid-1' },
        })
        expect(result.payload.result).toMatchObject({ id: 3, status: 'RESOLVED', resolvedBy: 'uid-1' })
        await expect(route.handler(makeCtx('{"id":3,"status":"OPEN"}'))).rejects.toMatchObject({ status: 400 })
        await expect(route.handler(makeCtx('{}'))).rejects.toMatchObject({ status: 400 })
    })

    it('统一下单在 ALIPAY 渠道下直接拒绝且不调用 RPC', async () => {
        const rpc = {} as PaymentRpc
        let called = 0
        rpc.unifiedOrder = async () => {
            called += 1
            return {
                paymentId: 1,
                outTradeNo: 'O1',
                amountCents: 100,
                channel: 'ALIPAY',
                accessMode: 'MP_MERCHANT',
                isExisting: false,
            }
        }
        const route = buildRoutes(rpc, null).find((item) => item.path === PAYMENT_PATHS.unifiedOrder)
        if (route === undefined) throw new Error('缺少统一下单路由')
        await expect(
            route.handler(makeCtx(JSON.stringify({ orderId: 1, channel: 'ALIPAY' }))),
        ).rejects.toMatchObject({
            status: 400,
            code: 'CHANNEL_UNAVAILABLE',
        })
        expect(called).toBe(0)
    })
})
