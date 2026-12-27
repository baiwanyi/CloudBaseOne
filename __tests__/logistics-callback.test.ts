/**
 * 物流回调测试：覆盖验签与 5 分钟防重放、回调处理器入参/摘要/幂等回执，以及 SQL 与路由静态约束。
 * 复用约定：守卫与处理器以内存 RPC 桩与真实时间戳驱动，不连接数据库；token 经测试环境变量注入。
 * 关键约束：签名为 token+timestamp+nonce 字典序 sha1；应答不含租户与运单内部标识；未命中归属安全忽略。
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { LogisticsCallbackApplyInput, LogisticsRpc } from '../cloudfunctions/logistics/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { resetConfigForTest } from '../cloudfunctions/logistics/lib/config'
import { LogisticsEndpoint } from '../cloudfunctions/logistics/logistics.contracts'
import { createLogisticsScope, type LogisticsScope } from '../cloudfunctions/logistics/middleware/context'
import { computeCallbackSignature } from '../cloudfunctions/logistics/middleware/guards'
import { buildRoutes } from '../cloudfunctions/logistics/routes'
import { LOGISTICS_PATHS } from '../cloudfunctions/logistics/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const CALLBACK_TOKEN = 'test-callback-token-0123456789'

beforeAll(() => {
    process.env['CLOUDBASE_ENV_ID'] = 'test-env'
    process.env['CLOUDBASE_APIKEY'] = 'test-api-key-for-logistics'
    process.env['WECHAT_LOGISTICS_CALLBACK_TOKEN'] = CALLBACK_TOKEN
    resetConfigForTest()
})

afterAll(() => {
    delete process.env['WECHAT_LOGISTICS_CALLBACK_TOKEN']
    resetConfigForTest()
})

function makeScope(): LogisticsScope {
    return createLogisticsScope({ requestId: 'req-1', startedAt: NOW })
}

function makeRequest(rawBody: string, query: Record<string, string> = {}): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/callback',
        path: '/callback',
        headers: { 'content-type': 'application/json' },
        query,
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function makeCtx(rawBody: string, query: Record<string, string> = {}): RouteContext<LogisticsScope> {
    return { request: makeRequest(rawBody, query), scope: makeScope(), params: {} }
}

function signedQuery(
    timestamp: string,
    nonce = 'nonce-1',
    token = CALLBACK_TOKEN,
    signature?: string,
): Record<string, string> {
    return {
        timestamp,
        nonce,
        signature: signature ?? computeCallbackSignature(token, timestamp, nonce),
    }
}

function callbackGuardsOf(): readonly HttpGuard<LogisticsScope>[] {
    const route = buildRoutes({} as LogisticsRpc).find((item) => item.path === LOGISTICS_PATHS.callback)
    if (route?.guards === undefined) throw new Error('缺少回调路由守卫')
    return route.guards
}

function callbackRoute(rpc: LogisticsRpc) {
    const route = buildRoutes(rpc).find((item) => item.path === LOGISTICS_PATHS.callback)
    if (route === undefined) throw new Error('缺少回调路由')
    return route
}

async function runGuards(guards: readonly HttpGuard<LogisticsScope>[], request: CloudFunctionRequest): Promise<void> {
    const scope = makeScope()
    for (const guard of guards) await guard(request, scope)
}

describe('物流回调验签与防重放', () => {
    it('签名忽略入参顺序，正确签名与毫秒时间戳可通过', async () => {
        expect(computeCallbackSignature('a', 'b', 'c')).toBe(computeCallbackSignature('c', 'a', 'b'))
        const guards = callbackGuardsOf()
        const nowSeconds = Math.floor(Date.now() / 1000)
        await expect(runGuards(guards, makeRequest('{}', signedQuery(String(nowSeconds))))).resolves.toBeUndefined()
        await expect(runGuards(guards, makeRequest('{}', signedQuery(String(Date.now()))))).resolves.toBeUndefined()
    })

    it('签名错误、参数缺失与超出 5 分钟的时间戳均返回 401', async () => {
        const guards = callbackGuardsOf()
        const nowSeconds = Math.floor(Date.now() / 1000)
        await expect(
            runGuards(guards, makeRequest('{}', signedQuery(String(nowSeconds), 'n', CALLBACK_TOKEN, '0'.repeat(40)))),
        ).rejects.toMatchObject({ status: 401, code: 'SIGNATURE_INVALID' })
        await expect(runGuards(guards, makeRequest('{}', {}))).rejects.toMatchObject({
            status: 401,
            code: 'SIGNATURE_INVALID',
        })
        await expect(
            runGuards(guards, makeRequest('{}', signedQuery(String(nowSeconds - 301)))),
        ).rejects.toMatchObject({ status: 401, code: 'SIGNATURE_EXPIRED' })
    })

    it('回调 token 未配置或过短返回 503', async () => {
        process.env['WECHAT_LOGISTICS_CALLBACK_TOKEN'] = 'short'
        resetConfigForTest()
        const guards = callbackGuardsOf()
        const nowSeconds = Math.floor(Date.now() / 1000)
        await expect(
            runGuards(guards, makeRequest('{}', signedQuery(String(nowSeconds), 'n', 'short'))),
        ).rejects.toMatchObject({ status: 503, code: 'CALLBACK_TOKEN_UNAVAILABLE' })
        process.env['WECHAT_LOGISTICS_CALLBACK_TOKEN'] = CALLBACK_TOKEN
        resetConfigForTest()
    })
})

describe('物流回调处理器', () => {
    it('校验入参并计算摘要与稳定事件键，回执不包含租户与运单内部标识', async () => {
        const captured: LogisticsCallbackApplyInput[] = []
        const rpc = {} as LogisticsRpc
        rpc.callbackApply = async (input) => {
            captured.push(input)
            return { ignored: false, isIdempotent: false, reason: null, deliveryId: 7, tenantId: 1, status: input.status || null }
        }
        const route = callbackRoute(rpc)
        const timestamp = String(Math.floor(Date.now() / 1000))
        const rawBody = JSON.stringify({
            waybillNo: 'WB100',
            status: 'IN_TRANSIT',
            tracking: { events: [{ status: 'IN_TRANSIT', time: 't1' }] },
        })
        const result = await route.handler(makeCtx(rawBody, signedQuery(timestamp)))
        expect(result.status).toBe(200)
        expect(result.payload).toMatchObject({ result: { received: true, ignored: false, isIdempotent: false } })
        expect(JSON.stringify(result.payload)).not.toContain('tenantId')
        expect(JSON.stringify(result.payload)).not.toContain('deliveryId')
        expect(captured[0]).toMatchObject({
            waybillNo: 'WB100',
            flashOrderNo: null,
            status: 'IN_TRANSIT',
            tracking: { events: [{ status: 'IN_TRANSIT', time: 't1' }] },
        })
        expect(captured[0]?.rawHash).toBe(createHash('sha256').update(rawBody).digest('hex'))
        expect(captured[0]?.eventId.startsWith('auto:')).toBe(true)

        await route.handler(makeCtx(rawBody, signedQuery(timestamp)))
        expect(captured[1]?.eventId).toBe(captured[0]?.eventId)

        const withEvent = JSON.stringify({ flashOrderNo: 'FS-1', eventId: 'evt-9', status: 'ACCEPTED' })
        await route.handler(makeCtx(withEvent, signedQuery(timestamp)))
        expect(captured[2]).toMatchObject({ waybillNo: null, flashOrderNo: 'FS-1', eventId: 'evt-9', status: 'ACCEPTED' })

        await expect(
            route.handler(makeCtx(JSON.stringify({ status: 'IN_TRANSIT' }), signedQuery(timestamp))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })

    it('未命中归属或状态流转被忽略时返回 200 忽略回执', async () => {
        const rpc = {} as LogisticsRpc
        rpc.callbackApply = async () => ({
            ignored: true,
            isIdempotent: false,
            reason: 'DELIVERY_NOT_FOUND',
            deliveryId: null,
            tenantId: null,
            status: null,
        })
        const route = callbackRoute(rpc)
        const timestamp = String(Math.floor(Date.now() / 1000))
        const result = await route.handler(
            makeCtx(JSON.stringify({ waybillNo: 'UNKNOWN', status: 'PICKED' }), signedQuery(timestamp)),
        )
        expect(result.status).toBe(200)
        expect(result.payload).toMatchObject({ result: { received: true, ignored: true } })
    })
})

describe('物流回调 SQL 与路由静态约束', () => {
    it('0036 与 0086 逐字同步，含事件表 RLS 与回调应用函数授权', () => {
        const sql = read('modules/mall/logistics/database/schema/0036_logistics_callback.sql')
        expect(sql).toBe(read('modules/mall/logistics/database/migrations/0086_logistics_callback.sql'))
        expect(sql).toContain('CREATE TABLE IF NOT EXISTS cbos.logistics_callback_event')
        expect(sql).toContain('ALTER TABLE cbos.logistics_callback_event ENABLE ROW LEVEL SECURITY;')
        expect(sql).toContain('ALTER TABLE cbos.logistics_callback_event FORCE ROW LEVEL SECURITY;')
        expect(sql).toContain('CREATE POLICY tenant_isolation ON cbos.logistics_callback_event')
        expect(sql).toContain('CONSTRAINT uq_logistics_callback_event UNIQUE (tenant_id, delivery_id, event_id)')
        expect(sql).toContain('ON CONFLICT (tenant_id, delivery_id, event_id) DO NOTHING')
        expect(sql).toContain('RETURNING id INTO v_inserted')
        expect(sql).toContain("'DELIVERY_NOT_FOUND'")
        expect(sql).toContain("'TRANSITION_DENIED'")
        expect(sql).toContain("v_row.provider = 'WECHAT_EXPRESS'")
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.logistics_callback_apply(text, text, text, text, jsonb, text) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.logistics_callback_apply(text, text, text, text, jsonb, text) TO service_role;')
    })

    it('契约端点、路径根、配置与路由守卫接入回调面', () => {
        expect(LogisticsEndpoint.CALLBACK).toBe('/logistics/callback')
        const routePath = read('cloudfunctions/logistics/lib/route-path.ts')
        expect(routePath).toContain("'/callback'")
        expect(read('cloudfunctions/logistics/lib/config.ts')).toContain("readEnvString('WECHAT_LOGISTICS_CALLBACK_TOKEN')")
        expect(read('cloudfunctions/logistics/function.config.ts')).toContain("'WECHAT_LOGISTICS_CALLBACK_TOKEN'")
        const routes = buildRoutes({} as LogisticsRpc)
        expect(routes).toHaveLength(10)
        const callback = routes.find((route) => route.path === LOGISTICS_PATHS.callback)
        expect(callback?.guards).toHaveLength(2)
        const shared = read('cloudfunctions/logistics/routes/shared.ts')
        expect(shared).toContain('createCallbackSignatureGuard()')
        expect(shared).toContain("callback: '/callback'")
    })
})
