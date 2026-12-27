/**
 * 积分云函数测试：校验 9 条路由装配、处理器透传、入参白名单剥离与配置契约接线。
 * 复用约定：处理器以内存 RPC 桩驱动，不连接数据库与身份网关。
 * 关键约束：管理处理器忽略请求体 tenantId；内部预留只接收事件与用量；非法策略与用量归一 400。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CreditRpc } from '../cloudfunctions/credit/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { CreditEndpoint, CreditPermission } from '../cloudfunctions/credit/credit.contracts'
import { createCreditScope, type CreditScope } from '../cloudfunctions/credit/middleware/context'
import { buildRoutes } from '../cloudfunctions/credit/routes'
import { CREDIT_PATHS } from '../cloudfunctions/credit/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<CreditScope> {
    const scope = createCreditScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/internal/grant',
        path: '/internal/grant',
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

describe('积分云函数路由与处理器', () => {
    it('装配 18 条 POST 路由且均含五段守卫，契约前缀一致', () => {
        const routes = buildRoutes({} as CreditRpc)
        expect(routes).toHaveLength(18)
        expect(routes.every((route) => route.method === 'POST' && route.guards?.length === 5)).toBe(true)
        for (const path of Object.values(CREDIT_PATHS)) {
            expect(routes.map((route) => route.path)).toContain(path)
        }
        expect(CreditEndpoint.INTERNAL_GRANT).toBe(`/credit${CREDIT_PATHS.internalGrant}`)
        expect(CreditEndpoint.INTERNAL_RESERVE).toBe(`/credit${CREDIT_PATHS.internalReserve}`)
        expect(CreditEndpoint.ADMIN_BALANCE).toBe(`/credit${CREDIT_PATHS.adminBalance}`)
        expect(CreditEndpoint.ADMIN_PACKS_LIST).toBe(`/credit${CREDIT_PATHS.adminPacksList}`)
        expect(CreditPermission.READ).toBe('credit:read')
        expect(CreditPermission.MANAGE).toBe('credit:manage')
    })

    it('内部发放与预留透传身份租户，剥离白名单外字段并校验入参', async () => {
        const rpc = {} as CreditRpc
        const grants: unknown[] = []
        const reserves: unknown[] = []
        rpc.grant = async (tenantId, input) => {
            grants.push({ tenantId, input })
            return {
                grantId: 1,
                source: 'PACK',
                amount: 100,
                remaining: 100,
                expiresAt: null,
                available: 100,
                isIdempotent: false,
            }
        }
        rpc.reserve = async (tenantId, input) => {
            reserves.push({ tenantId, input })
            return {
                consumptionId: 3,
                status: 'AUTH',
                eventType: input.eventType,
                units: input.units,
                unitPrice: 1,
                amount: input.units,
                available: 97,
                frozen: input.units,
                isIdempotent: false,
            }
        }
        const grantResult = await routeOf(rpc, CREDIT_PATHS.internalGrant).handler(
            makeCtx(JSON.stringify({ source: 'PACK', amount: 100, idempotencyKey: 'k1', tenantId: 9, extra: 'x' })),
        )
        expect(grantResult.status).toBe(200)
        expect(grants).toEqual([{ tenantId: 1, input: { source: 'PACK', amount: 100, idempotencyKey: 'k1' } }])

        const reserveResult = await routeOf(rpc, CREDIT_PATHS.internalReserve).handler(
            makeCtx(
                JSON.stringify({
                    eventType: 'order_create',
                    units: 3,
                    idempotencyKey: 'r1',
                    refId: 'order-1',
                    tenantId: 9,
                    amount: 0,
                }),
            ),
        )
        expect(reserveResult.status).toBe(200)
        expect(reserves).toEqual([
            { tenantId: 1, input: { eventType: 'order_create', units: 3, idempotencyKey: 'r1', refId: 'order-1' } },
        ])

        await expect(
            routeOf(rpc, CREDIT_PATHS.internalReserve).handler(
                makeCtx(JSON.stringify({ eventType: 'OrderCreate', units: 3, idempotencyKey: 'r1' })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(
            routeOf(rpc, CREDIT_PATHS.internalReserve).handler(
                makeCtx(JSON.stringify({ eventType: 'order_create', units: 0, idempotencyKey: 'r1' })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(
            routeOf(rpc, CREDIT_PATHS.internalGrant).handler(
                makeCtx(JSON.stringify({ source: 'UNKNOWN', amount: 10, idempotencyKey: 'k1' })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })

    it('内部提交与回滚接受幂等键或消费 ID，缺失标识归一 400', async () => {
        const rpc = {} as CreditRpc
        const commits: unknown[] = []
        const releases: unknown[] = []
        rpc.commit = async (tenantId, input) => {
            commits.push({ tenantId, input })
            return { consumptionId: 3, status: 'COMMIT', amount: 3, charged: 3, shortfall: 0, available: 97, frozen: 0, isIdempotent: false }
        }
        rpc.release = async (tenantId, input) => {
            releases.push({ tenantId, input })
            return { consumptionId: 4, status: 'ROLLBACK', amount: 5, available: 97, frozen: 0, isIdempotent: false }
        }
        const commitResult = await routeOf(rpc, CREDIT_PATHS.internalCommit).handler(
            makeCtx(JSON.stringify({ idempotencyKey: 'r1', tenantId: 9 })),
        )
        expect(commitResult.status).toBe(200)
        expect(commits).toEqual([{ tenantId: 1, input: { idempotencyKey: 'r1' } }])
        await routeOf(rpc, CREDIT_PATHS.internalRollback).handler(makeCtx(JSON.stringify({ consumptionId: 4 })))
        expect(releases).toEqual([{ tenantId: 1, input: { consumptionId: 4 } }])
        await expect(routeOf(rpc, CREDIT_PATHS.internalCommit).handler(makeCtx('{}'))).rejects.toMatchObject({
            status: 400,
            code: 'PARAMS_INVALID',
        })
        await expect(routeOf(rpc, CREDIT_PATHS.internalRollback).handler(makeCtx('{}'))).rejects.toMatchObject({
            status: 400,
            code: 'PARAMS_INVALID',
        })
    })

    it('管理端点返回余额与目录白名单，策略保存校验枚举与倍率范围', async () => {
        const rpc = {} as CreditRpc
        const policyInputs: unknown[] = []
        rpc.balanceGet = async (tenantId) => {
            expect(tenantId).toBe(1)
            return { available: 100, frozen: 0, consumedThisMonth: 5, updatedAt: '2026-12-26T00:00:00Z' }
        }
        rpc.policyGet = async () => ({
            enabled: true,
            shortfallStrategy: 'STRICT',
            overdraftLimit: 0,
            alertThresholds: [80, 50, 20],
            priceMultipliers: {},
            updatedAt: null,
        })
        rpc.policyUpsert = async (_tenantId, input) => {
            policyInputs.push(input)
            return {
                enabled: true,
                shortfallStrategy: 'GRACE',
                overdraftLimit: 500,
                alertThresholds: [90],
                priceMultipliers: { image_generate: 0.5 },
                updatedAt: '2026-12-26T00:00:00Z',
            }
        }
        rpc.priceCatalogList = async () => ({
            items: [{ eventType: 'order_create', baseCredits: 1, complexityFactorMilli: 1000, status: 1, updatedAt: '2026-12-26T00:00:00Z' }],
        })
        rpc.packList = async () => ({
            items: [{ code: 'pack_1000', name: '1,000 积分加量包', amount: 1000, priceCents: 5000, validityDays: 30, minTier: 'personal', status: 1 }],
        })
        const balance = await routeOf(rpc, CREDIT_PATHS.adminBalance).handler(makeCtx('{}'))
        expect(balance.status).toBe(200)
        expect(balance.payload.result).toEqual({ available: 100, frozen: 0, consumedThisMonth: 5, updatedAt: '2026-12-26T00:00:00Z' })
        const policy = await routeOf(rpc, CREDIT_PATHS.adminPolicyGet).handler(makeCtx('{}'))
        expect(policy.payload.result).toMatchObject({ shortfallStrategy: 'STRICT', overdraftLimit: 0 })

        const upsert = await routeOf(rpc, CREDIT_PATHS.adminPolicyUpsert).handler(
            makeCtx(
                JSON.stringify({
                    shortfallStrategy: 'GRACE',
                    overdraftLimit: 500,
                    priceMultipliers: { image_generate: 0.5 },
                    alertThresholds: [90],
                    tenantId: 9,
                }),
            ),
        )
        expect(upsert.status).toBe(200)
        expect(policyInputs).toEqual([
            {
                shortfallStrategy: 'GRACE',
                overdraftLimit: 500,
                priceMultipliers: { image_generate: 0.5 },
                alertThresholds: [90],
            },
        ])
        await expect(
            routeOf(rpc, CREDIT_PATHS.adminPolicyUpsert).handler(makeCtx(JSON.stringify({ shortfallStrategy: 'FREE' }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(
            routeOf(rpc, CREDIT_PATHS.adminPolicyUpsert).handler(
                makeCtx(JSON.stringify({ priceMultipliers: { image_generate: 0.01 } })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(
            routeOf(rpc, CREDIT_PATHS.adminPolicyUpsert).handler(makeCtx(JSON.stringify({ alertThresholds: [101] }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })

        const catalog = await routeOf(rpc, CREDIT_PATHS.adminPriceCatalogList).handler(makeCtx('{}'))
        expect(catalog.payload.result).toEqual({
            items: [{ eventType: 'order_create', baseCredits: 1, complexityFactorMilli: 1000, status: 1, updatedAt: '2026-12-26T00:00:00Z' }],
        })
        const packs = await routeOf(rpc, CREDIT_PATHS.adminPacksList).handler(makeCtx('{}'))
        expect(packs.payload.result).toEqual({
            items: [{ code: 'pack_1000', name: '1,000 积分加量包', amount: 1000, priceCents: 5000, validityDays: 30, minTier: 'personal', status: 1 }],
        })
    })
})

describe('积分云函数配置与守卫接线', () => {
    it('配置读取内部密钥与 CIDR，路由根覆盖内部面与管理面，权限常量传入守卫', () => {
        const config = read('cloudfunctions/credit/lib/config.ts')
        expect(config).toContain("readEnvString('CREDIT_INTERNAL_KEY')")
        expect(config).toContain("readCidrs('CREDIT_ALLOWED_CIDRS')")
        const fnConfig = read('cloudfunctions/credit/function.config.ts')
        expect(fnConfig).toContain("name: 'credit'")
        expect(fnConfig).toContain("path: '/credit'")
        expect(fnConfig).toContain("'CREDIT_INTERNAL_KEY'")
        expect(fnConfig).toContain("'CREDIT_ALLOWED_CIDRS'")
        const routePath = read('cloudfunctions/credit/lib/route-path.ts')
        expect(routePath).toContain("'/internal'")
        expect(routePath).toContain("'/admin'")
        const shared = read('cloudfunctions/credit/routes/shared.ts')
        expect(shared).toContain('createSessionGuard(CreditPermission.READ)')
        expect(shared).toContain('createSessionGuard(CreditPermission.MANAGE)')
        expect(shared).toContain('createInternalGuard()')
        const index = read('cloudfunctions/credit/index.ts')
        expect(index).toContain('shouldAwaitCompletion: true')
        expect(index).toContain('API_SECURITY_HEADERS')
    })
})
