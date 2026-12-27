/**
 * 积分加量包发放与对账测试：校验 0041/0092 逐字同步、端点契约与 RPC 接线、处理器透传与入参校验。
 * 复用约定：内存 RPC 桩直接调用路由处理器，不连接数据库；纯核对以静态断言完成。
 * 关键约束：加量包只接收编码与幂等键；对账差异以 issues 原样返回并记录 info 告警。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CreditRpc } from '../cloudfunctions/credit/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import {
    CreditEndpoint,
    type CreditGrantResult,
    type CreditReconcileResult,
} from '../cloudfunctions/credit/credit.contracts'
import { createCreditScope, type CreditScope } from '../cloudfunctions/credit/middleware/context'
import { buildRoutes } from '../cloudfunctions/credit/routes'
import { CREDIT_PATHS } from '../cloudfunctions/credit/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const SQL = 'modules/mall/credit/database/schema/0041_credit_pack_reconcile.sql'

function makeCtx(rawBody: string): RouteContext<CreditScope> {
    const scope = createCreditScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/internal/pack',
        path: '/internal/pack',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
    return { request, scope, params: {} }
}

function routeOf(rpc: CreditRpc, path: string) {
    const route = buildRoutes(rpc).find((item) => item.path === path)
    if (route === undefined) throw new Error(`缺少路由：${path}`)
    return route
}

const GRANT: CreditGrantResult = {
    grantId: 9,
    source: 'PACK',
    amount: 1000,
    remaining: 1000,
    expiresAt: '2027-01-25T00:00:00Z',
    available: 1000,
    isIdempotent: false,
}

const RECONCILE_OK: CreditReconcileResult = {
    tenantId: 1,
    checkedAt: '2026-12-26T00:00:00Z',
    consistent: true,
    account: { available: 1000, frozen: 0 },
    ledgerDeltaSum: 1000,
    pendingReserveAmount: 0,
    issues: [],
}

describe('积分加量包与对账 SQL', () => {
    it('0041 与 0092 逐字同步，函数仅授 service_role', () => {
        const sql = read(SQL)
        expect(sql).toBe(read('modules/mall/credit/database/migrations/0092_credit_pack_reconcile.sql'))
        for (const signature of ['credit_pack_apply(bigint, jsonb)', 'credit_reconcile(bigint)']) {
            expect(sql).toContain(`CREATE OR REPLACE FUNCTION public.${signature.split('(')[0]}(`)
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
    })

    it('加量包校验目录与编码并按有效期调用发放，对账比对流水与冻结预留', () => {
        const sql = read(SQL)
        expect(sql).toContain("v_code !~ '^[a-z0-9_]{2,32}$'")
        expect(sql).toContain('FROM cbos.credit_pack AS k WHERE k.code = v_code AND k.status = 1')
        expect(sql).toContain("'PACK_NOT_FOUND'")
        expect(sql).toContain('v_pack.validity_days')
        expect(sql).toContain("RETURN public.credit_grant(p_tenant_id, jsonb_build_object(")
        expect(sql).toContain("'source', 'PACK'")
        expect(sql).toContain("'packCode', v_pack.code")
        expect(sql).toContain("'LEDGER_BALANCE_MISMATCH'")
        expect(sql).toContain("'FROZEN_MISMATCH'")
        expect(sql).toContain("'ledgerDeltaSum'")
        expect(sql).toContain("'pendingReserveAmount'")
        expect(sql).toContain("'consistent', jsonb_array_length(v_issues) = 0")
    })
})

describe('积分加量包与对账端点', () => {
    it('契约与 RPC 接线包含加量包与对账方法', () => {
        expect(CreditEndpoint.INTERNAL_PACK).toBe(`/credit${CREDIT_PATHS.internalPack}`)
        expect(CreditEndpoint.INTERNAL_RECONCILE).toBe(`/credit${CREDIT_PATHS.internalReconcile}`)
        const rpcSource = read('cloudfunctions/credit/lib/rpc.ts')
        expect(rpcSource).toContain("'credit_pack_apply'")
        expect(rpcSource).toContain("'credit_reconcile'")
        expect(rpcSource).toContain('PACK_NOT_FOUND: 404')
    })

    it('加量包处理器透传租户与编码幂等键，非法编码或缺失幂等键归一 400', async () => {
        const rpc = {} as CreditRpc
        const captured: unknown[] = []
        rpc.packApply = async (tenantId, input) => {
            captured.push({ tenantId, input })
            return GRANT
        }
        const route = routeOf(rpc, CREDIT_PATHS.internalPack)
        const result = await route.handler(
            makeCtx(
                JSON.stringify({
                    packCode: 'pack_1000',
                    idempotencyKey: 'pack-order-1',
                    refId: 'pay-1',
                    tenantId: 9,
                    amount: 999999,
                }),
            ),
        )
        expect(result.status).toBe(200)
        expect(result.payload.result).toEqual(GRANT)
        expect(captured).toEqual([
            { tenantId: 1, input: { packCode: 'pack_1000', idempotencyKey: 'pack-order-1', refId: 'pay-1' } },
        ])
        await expect(
            route.handler(makeCtx(JSON.stringify({ packCode: 'PACK_1000', idempotencyKey: 'k1' }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(
            route.handler(makeCtx(JSON.stringify({ packCode: 'pack_1000' }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })

    it('对账处理器返回一致结果，存在差异时原样返回 issues 且不抛错', async () => {
        const rpc = {} as CreditRpc
        rpc.reconcile = async () => RECONCILE_OK
        const route = routeOf(rpc, CREDIT_PATHS.internalReconcile)
        const okResult = await route.handler(makeCtx('{}'))
        expect(okResult.status).toBe(200)
        expect(okResult.payload.result).toEqual(RECONCILE_OK)

        const mismatch: CreditReconcileResult = {
            ...RECONCILE_OK,
            consistent: false,
            account: { available: 1000, frozen: 5 },
            issues: [
                {
                    code: 'LEDGER_BALANCE_MISMATCH',
                    message: '账户可用与冻结合计与流水累计不一致',
                    expected: 1000,
                    actual: 1005,
                },
                {
                    code: 'FROZEN_MISMATCH',
                    message: '冻结积分与待提交预留合计不一致',
                    expected: 0,
                    actual: 5,
                },
            ],
        }
        const mismatchRpc = {} as CreditRpc
        mismatchRpc.reconcile = async () => mismatch
        const mismatchResult = await routeOf(mismatchRpc, CREDIT_PATHS.internalReconcile).handler(makeCtx('{}'))
        expect(mismatchResult.status).toBe(200)
        expect(mismatchResult.payload.result).toEqual(mismatch)
    })
})
